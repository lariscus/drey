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

export class PluginAnswer {
  private readonly record = new AnswerRecord();
  /** The program's signal. */
  private readonly stop = new AbortController();
  private settle!: { readonly done: (result: LlmChatResult) => void; readonly failed: (error: unknown) => void };
  private readonly over = new Promise<LlmChatResult>((done, failed) => (this.settle = { done, failed }));
  /** The last call that came in; the next one waits for it. */
  private queue: Promise<unknown> = Promise.resolve();
  /** The call that runs now. */
  private asking: OpenCall | null = null;
  /** In which reply the program heard that its rounds are used up. */
  private toldAt: number | null = null;

  constructor(private readonly order: PluginAnswerOrder) {}

  async run(): Promise<LlmChatResult> {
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
      options.beforeRound?.();
      void this.read(source.answer(this.request(tools))).catch(this.settle.failed);
      return await this.over;
    } catch (error) {
      throw withPartial(options.signal?.aborted === true ? cancelledError() : error, this.record.result(''));
    } finally {
      options.signal?.removeEventListener('abort', cancelled);
      gone.removeEventListener('abort', left);
      this.stop.abort();
      tools?.close();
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
    for await (const event of events) {
      if (this.stop.signal.aborted) {
        return;
      }
      if (this.take(event)) {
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
        this.finish(event.cut);
        return true;
    }
  }

  private finish(cut?: 'output' | 'context'): void {
    this.givenUp();
    const result = this.record.result();
    if (result.text === '' && result.toolTrace === undefined) {
      this.settle.failed(new LlmError('bad-reply', `${this.order.source.name} returned no answer.${cut === 'context' ? ' The model\'s context window is full: start a new chat or attach less.' : ''}`));
      return;
    }
    this.settle.done({ ...result, ...(cut === undefined ? {} : { truncated: true }), ...(cut === 'context' ? { contextFull: true as const } : {}) });
  }

  /** One call after the other, as in Drey's own loop: a question to the owner stands alone, and what a call read counts for the next. */
  private inTurn(name: string, argsJson: string, signal: AbortSignal): Promise<ToolAnswer> {
    const answer = this.queue.then(() => this.call(name, argsJson, signal));
    this.queue = answer.catch(() => undefined);
    return answer;
  }

  private async call(name: string, argsJson: string, signal: AbortSignal): Promise<ToolAnswer> {
    // It gave up while another call ran, or the answer is over: then this one never starts.
    signal.throwIfAborted();
    const { options } = this.order;
    if (this.record.round() > (options.maxToolRounds ?? DEFAULT_TOOL_ROUNDS)) {
      return this.noMoreRounds();
    }
    const call = this.record.call(name, argsJson);
    const answer = await this.toolAnswer({ id: call.id, name, argsJson }, signal);
    call.answered(answer);
    signal.throwIfAborted();
    if ((options.finalTools ?? []).includes(name) && !answerText(answer).startsWith('Error:')) {
      this.settle.done(this.record.result(answerText(answer)));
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

  private async toolAnswer(call: OpenCall, signal: AbortSignal): Promise<ToolAnswer> {
    const { options } = this.order;
    const { id, name, argsJson } = call;
    this.asking = call;
    try {
      const specs = new Map(this.specs().map((spec) => [spec.name, spec]));
      return await runToolCall({ id, type: 'function', function: { name, arguments: argsJson } }, specs, { ...options, signal });
    } catch (error) {
      if (!signal.aborted) {
        throw error;
      }
      this.givenUp();
      return GIVEN_UP;
    } finally {
      this.asking = null;
    }
  }

  /** The step of a call nobody waits for any more ends too: its question is gone from the screen. */
  private givenUp(): void {
    if (this.asking !== null && !this.stop.signal.aborted) {
      this.order.options.onToolEvent?.({ phase: 'end', ...this.asking, ok: false, resultHead: GIVEN_UP });
    }
    this.asking = null;
  }

  /** The program is told once to answer without tools; one that calls on all the same is ended. */
  private noMoreRounds(): string {
    this.toldAt ??= this.record.steps;
    this.record.budgetUsedUp = true;
    if (this.record.steps > this.toldAt) {
      this.settle.done(this.record.result(''));
      throw cancelledError();
    }
    return `Error: ${CLOSING_NOTE}`;
  }
}
