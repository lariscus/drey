/**
 * One answer of a model a plugin brings (ADR-0211). Its program has a tool loop of its own; what the loop of
 * `shared/llm/tool-loop.ts` does for a provider is done here at the tool server: the same check and run of a call, one
 * call at a time, the user's round budget, the tools that end a turn, and the caller's word before anything more goes to
 * the model.
 */
import { cancelledError } from '../../shared/abort';
import { CLOSING_NOTE, DEFAULT_TOOL_ROUNDS, answerText, runToolCall, withPartial, type EffortLevel, type LlmChatResult, type ToolAnswer, type ToolSpec } from '../../shared/llm';
import type { ModelEvent, ModelRequest, ModelSource, ModelTools } from '../../shared/plugin-api';
import { LlmError, type LlmChatOptions } from '../llm';
import { AnswerRecord, GIVEN_UP } from './answer-record';
import { AnswerTools } from './answer-tools';
import { readEvent } from './model-event';

/** A week: longer than a question stays of use, and within what a timer of a program can hold. */
export const CALL_TIMEOUT_MS = 7 * 24 * 60 * 60 * 1000;

export interface PluginAnswerOrder {
  readonly source: ModelSource;
  readonly model: string;
  readonly effort: EffortLevel | undefined;
  readonly system: string;
  readonly prompt: string;
  readonly options: LlmChatOptions;
  /** Aborts when the plugin, or its registration, goes. */
  readonly gone: AbortSignal;
  readonly keepAliveMs?: number;
}

interface OpenCall {
  readonly id: string;
  readonly name: string;
  readonly argsJson: string;
}

/** How an answer came to its end. What it was made of is read from the record later, once no call runs any more. */
interface Ending {
  /** The text of the answer, where it is not what the model said last. */
  readonly final?: string;
  readonly cut?: 'output' | 'context';
}

export class PluginAnswer {
  private readonly record = new AnswerRecord();
  /** The program's signal. */
  private readonly stop = new AbortController();
  private settle!: { readonly done: (ending: Ending) => void; readonly failed: (error: unknown) => void };
  private readonly over = new Promise<Ending>((done, failed) => (this.settle = { done, failed }));
  /** The last call that came in; the next one waits for it. */
  private queue: Promise<unknown> = Promise.resolve();
  /** The program heard that its rounds are used up: which reply it was in, and how often it may hear it. */
  private told: { readonly begun: number; left: number } | null = null;

  constructor(private readonly order: PluginAnswerOrder) {}

  async run(): Promise<LlmChatResult> {
    const { options } = this.order;
    try {
      const ending = await this.ended();
      // His Stop also ends the wait for a call that still runs.
      options.signal?.throwIfAborted();
      return this.resultOf(ending);
    } catch (error) {
      throw withPartial(options.signal?.aborted === true ? cancelledError() : error, this.record.result(''));
    }
  }

  /** The end of the answer. No question waits and no call runs any more then: what he had agreed to is done, and the record says what came of it. */
  private async ended(): Promise<Ending> {
    const { gone, options, source } = this.order;
    const cancelled = (): void => this.settle.failed(cancelledError());
    const left = (): void => this.settle.failed(new LlmError('unsupported', `${source.name} was switched off while it answered.`));
    options.signal?.addEventListener('abort', cancelled, { once: true });
    gone.addEventListener('abort', left, { once: true });
    // Handled where it is awaited; it can fail before that.
    this.over.catch(() => undefined);
    let tools: AnswerTools | null = null;
    try {
      options.signal?.throwIfAborted();
      tools = this.takesTools() ? await AnswerTools.start({ specs: () => this.specs(), call: (name, argsJson, signal) => this.inTurn(name, argsJson, signal) }, this.order.keepAliveMs) : null;
      // Only now, and only while it is still wanted, do the words leave Drey.
      options.signal?.throwIfAborted();
      if (gone.aborted) {
        left();
        return await this.over;
      }
      options.beforeRound?.();
      void this.read(source.answer(this.request(tools))).catch(this.settle.failed);
      return await this.over;
    } finally {
      options.signal?.removeEventListener('abort', cancelled);
      gone.removeEventListener('abort', left);
      this.stop.abort();
      tools?.close();
      await this.queue;
    }
  }

  private takesTools(): boolean {
    return this.order.options.onToolCall !== undefined && this.specs().length > 0;
  }

  private specs(): readonly ToolSpec[] {
    return this.order.options.tools ?? [];
  }

  private request(server: AnswerTools | null): ModelRequest {
    const { model, effort, system, prompt, options } = this.order;
    const tools: ModelTools | null = server === null ? null : { url: server.url, key: server.key, names: this.specs().map(({ name }) => name), callTimeoutMs: CALL_TIMEOUT_MS };
    return {
      model,
      ...(effort === undefined ? {} : { effort }),
      system,
      prompt,
      attachments: options.attachments ?? [],
      tools,
      ...(options.maxOutputTokens === undefined ? {} : { maxOutputTokens: options.maxOutputTokens }),
      signal: this.stop.signal,
    };
  }

  private async read(events: AsyncIterable<ModelEvent>): Promise<void> {
    for await (const given of events) {
      if (this.stop.signal.aborted) {
        return;
      }
      const event = readEvent(given);
      if (event !== null && this.take(event)) {
        return;
      }
    }
    throw new LlmError('bad-reply', `${this.order.source.name} ended before the answer was complete.`);
  }

  /** Whether the answer is over with this event. */
  private take(event: ModelEvent): boolean {
    const { options } = this.order;
    switch (event.kind) {
      case 'text':
        this.record.text(event.text);
        options.onDelta?.(event.text);
        return false;
      case 'reasoning':
        this.record.reasoning(event.text);
        options.onReasoning?.(event.text);
        return false;
      case 'step':
        this.record.step();
        return false;
      case 'usage':
        this.record.used(event.usage);
        return false;
      case 'refused':
        this.settle.failed(new LlmError('refused', event.reason));
        return true;
      case 'end':
        this.settle.done(event.cut === undefined ? {} : { cut: event.cut });
        return true;
    }
  }

  private resultOf({ final, cut }: Ending): LlmChatResult {
    const result = this.record.result(final);
    if (result.text === '' && result.toolTrace === undefined) {
      throw new LlmError('bad-reply', `${this.order.source.name} returned no answer.${cut === 'context' ? ' The model\'s context window is full: start a new chat or attach less.' : ''}`);
    }
    return { ...result, ...(cut === undefined ? {} : { truncated: true }), ...(cut === 'context' ? { contextFull: true as const } : {}) };
  }

  private get maxRounds(): number {
    return this.order.options.maxToolRounds ?? DEFAULT_TOOL_ROUNDS;
  }

  /** One call after the other, as in Drey's own loop: a question to the owner stands alone, and what a call read counts for the next. */
  private async inTurn(name: string, argsJson: string, signal: AbortSignal): Promise<ToolAnswer> {
    signal.throwIfAborted();
    const over = (): void => this.record.callOver();
    // The program goes on once it gave a call up, also while what he agreed to still runs.
    signal.addEventListener('abort', over, { once: true });
    try {
      if (this.record.came() > this.maxRounds) {
        return this.noMoreRounds();
      }
      const call = this.record.call(name, argsJson);
      const answer = this.queue.then(() => this.call({ id: call.id, name, argsJson }, call.answered, signal));
      this.queue = answer.catch(() => undefined);
      return await answer;
    } finally {
      signal.removeEventListener('abort', over);
      over();
    }
  }

  private async call(call: OpenCall, answered: (answer: ToolAnswer) => void, signal: AbortSignal): Promise<ToolAnswer> {
    // It gave up while another call ran, or the answer is over: then this one never starts.
    signal.throwIfAborted();
    const answer = await this.toolAnswer(call, signal);
    // Before anything else: it happened, whether somebody still waits for it or not.
    answered(answer);
    signal.throwIfAborted();
    if ((this.order.options.finalTools ?? []).includes(call.name) && !answerText(answer).startsWith('Error:')) {
      this.settle.done({ final: answerText(answer) });
      throw cancelledError();
    }
    this.mayGoOn();
    return answer;
  }

  /** The caller's word before anything more reaches the model; its refusal ends the answer, and this call gets none. */
  private mayGoOn(): void {
    try {
      this.order.options.beforeRound?.();
    } catch (error) {
      this.settle.failed(error);
      throw error;
    }
  }

  /** Resolves when the call is over: what he agreed to is waited for, also once the program gave the call up. */
  private async toolAnswer(call: OpenCall, signal: AbortSignal): Promise<ToolAnswer> {
    const { options } = this.order;
    const { id, name, argsJson } = call;
    try {
      const specs = new Map(this.specs().map((spec) => [spec.name, spec]));
      return await runToolCall({ id, type: 'function', function: { name, arguments: argsJson } }, specs, { ...options, signal });
    } catch (error) {
      if (!signal.aborted) {
        throw error;
      }
      if (options.signal?.aborted !== true) {
        // Its step ends too: the question is gone from the screen.
        options.onToolEvent?.({ phase: 'end', ...call, ok: false, resultHead: GIVEN_UP });
      }
      return GIVEN_UP;
    }
  }

  /**
   * The program is told to answer without tools. Its next reply that calls all the same ends the answer. Where the plugin
   * does not say when a reply begins, it hears this as often as it had rounds: a model that never stops asking would use
   * up the account.
   */
  private noMoreRounds(): string {
    this.told ??= { begun: this.record.begun, left: Math.max(1, this.maxRounds) };
    this.record.budgetUsedUp = true;
    if (this.record.begun > this.told.begun || this.told.left-- <= 0) {
      this.settle.done({ final: '' });
      throw cancelledError();
    }
    return `Error: ${CLOSING_NOTE}`;
  }
}
