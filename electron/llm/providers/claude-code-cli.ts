/**
 * The Claude Code CLI provider (ADR-0047): headless `claude -p` with
 * `--output-format stream-json`, the session id from the `init` event and
 * `--resume` for continuation.
 *
 * Deliberate boundaries:
 * - **No tools at all.** The program answers from the prompt alone
 *   ({@link CLOSED_START}): its own file tools, the user's MCP servers,
 *   hooks and plugins would read past Drey's access check (ADR-0141). Pia's
 *   chat on the same program starts as closed.
 * - Model access and authentication are the CLI's own (its login/config);
 *   `--model` is passed through when one is set in Drey's settings, and
 *   is optional -- without it the CLI's default model answers.
 * - The prompt (flattened transcript) rides stdin, never argv; the model
 *   id and session ref are the only user-controlled argv members and are
 *   strict-token validated (`isValidCliToken`).
 * - A call with pictures sends the same prompt as one stream-json user
 *   message whose content holds them (`--input-format stream-json`, the form
 *   Pia's harness writes): the program gets them on its input and needs no
 *   tool or file for them.
 */
import { CONTEXT_FULL, anthropicCounters, flattenMessages, type ChatMessage, type LlmCapabilities, type LlmChatResult } from '../../../shared/llm';
import type { AppConfig } from '../../../shared/app-config';
import { modelOfCall } from '../call-target';
import { LlmChatOptions } from '../llm-client';
import { LlmError } from '../llm-errors';
import { CliProviderBase, isValidCliToken } from './cli-base';
import type { CliEventSink, CliLineHandler } from './cli-reply';

/** What the program counted for one model. */
interface ModelUsage {
  inputTokens?: unknown;
  cacheReadInputTokens?: unknown;
  cacheCreationInputTokens?: unknown;
  contextWindow?: unknown;
}

/** Loose shapes of the stream-json dialect; everything else is ignored. */
interface StreamEvent {
  type?: unknown;
  subtype?: unknown;
  session_id?: unknown;
  is_error?: unknown;
  stop_reason?: unknown;
  result?: unknown;
  event?: {
    type?: unknown;
    content_block?: { type?: unknown };
    delta?: { type?: unknown; text?: unknown; thinking?: unknown };
  };
  message?: {
    content?: Array<{ type?: unknown; text?: unknown; thinking?: unknown }>;
    stop_reason?: unknown;
    usage?: unknown;
  };
  usage?: unknown;
  modelUsage?: Readonly<Record<string, ModelUsage | null>>;
}

/**
 * No built-in tool, only the MCP servers named on the command line (none), no settings source at all
 * (no user hooks, plugins or permissions; `project` would still take a `CLAUDE.md` of any folder above), no skills or commands, and nobody is asked for a permission.
 */
const CLOSED_START = ['--tools', '', '--strict-mcp-config', '--setting-sources', '', '--disable-slash-commands', '--permission-mode', 'dontAsk'] as const;

/** Without this setting the program sends the model's thinking with empty text. The file lies in the call's own folder. */
const SETTINGS_FILE = 'settings.json';
const SETTINGS = { showThinkingSummaries: true } as const;

function hasPictures(options: LlmChatOptions): boolean {
  return (options.attachments?.length ?? 0) > 0;
}

export class ClaudeCodeCliProvider extends CliProviderBase {
  readonly id = 'claude-code' as const;
  /** The models (empty: the program's own) that refused an effort level. */
  private readonly noEffort = new Set<string>();

  /** `folder`: the program's own folder, empty but for a running call. */
  constructor(
    private readonly config: { get(): Pick<AppConfig, 'llm'> },
    private readonly folder: () => string,
  ) {
    super();
  }

  /**
   * A program or a model that does not take the effort level says so before it answers: the call starts once more
   * without it, and later calls of that model start without it.
   */
  override async chat(messages: readonly ChatMessage[], options: LlmChatOptions = {}): Promise<LlmChatResult> {
    const model = modelOfCall(options.model, this.config.get().llm.model) ?? '';
    const plain = { ...options, effort: undefined };
    if (options.effort === undefined || this.noEffort.has(model)) {
      return super.chat(messages, plain);
    }
    let began = false;
    const onDelta = options.onDelta && ((delta: string) => ((began = true), options.onDelta!(delta)));
    try {
      return await super.chat(messages, { ...options, onDelta });
    } catch (err) {
      if (began || !(err instanceof LlmError) || !/\beffort\b/i.test(err.message)) {
        throw err;
      }
    }
    const answer = await super.chat(messages, plain);
    this.noEffort.add(model);
    return answer;
  }

  protected workdir(): string {
    return this.folder();
  }

  protected override files(): Readonly<Record<string, string>> {
    return { [SETTINGS_FILE]: JSON.stringify(SETTINGS) };
  }

  capabilities(): LlmCapabilities {
    return {
      tools: false,
      streaming: true,
      sessions: true,
      modelListing: false,
      imageAttachments: true,
      ...(this.noEffort.has(this.config.get().llm.model ?? '') ? {} : { effort: 'default' as const }),
    };
  }

  protected readonly exe = 'claude';

  protected buildArgs(options: LlmChatOptions): string[] {
    const { llm } = this.config.get();
    if (!llm.enabled) {
      throw new LlmError('disabled', 'Language models are off.');
    }
    const args = ['-p', '--output-format', 'stream-json', '--verbose', ...CLOSED_START, '--settings', SETTINGS_FILE];
    if (hasPictures(options)) {
      args.push('--input-format', 'stream-json');
    }
    if (options.onDelta) {
      args.push('--include-partial-messages');
    }
    const model = modelOfCall(options.model, llm.model);
    if (model !== null) {
      if (!isValidCliToken(model)) {
        throw new LlmError('no-model', `"${model}" is not a usable model id for the CLI.`);
      }
      args.push('--model', model);
    }
    if (options.effort !== undefined) {
      args.push('--effort', options.effort);
    }
    if (options.sessionRef !== undefined) {
      if (!isValidCliToken(options.sessionRef)) {
        throw new LlmError('unsupported', `"${options.sessionRef}" is not a usable session id.`);
      }
      args.push('--resume', options.sessionRef);
    }
    return args;
  }

  protected override input(messages: readonly ChatMessage[], options: LlmChatOptions): string {
    const prompt = flattenMessages(messages);
    if (!hasPictures(options)) {
      return prompt;
    }
    const pictures = options.attachments!.map(({ mediaType, base64 }) => ({ type: 'image', source: { type: 'base64', media_type: mediaType, data: base64 } }));
    return `${JSON.stringify({ type: 'user', message: { role: 'user', content: [...pictures, { type: 'text', text: prompt }] } })}\n`;
  }

  protected handleLine: CliLineHandler = (line, sink) => {
    let event: StreamEvent;
    try {
      event = JSON.parse(line) as StreamEvent;
    } catch {
      return; // A non-JSON line (banner noise) -- skip it.
    }
    switch (event.type) {
      case 'system':
        if (event.subtype === 'init' && typeof event.session_id === 'string') {
          sink.sessionRef(event.session_id);
        }
        break;
      case 'stream_event': {
        this.streamed(event.event, sink);
        break;
      }
      case 'assistant': {
        for (const block of event.message?.content ?? []) {
          if (block.type === 'thinking' && typeof block.thinking === 'string') {
            sink.thought(block.thinking);
          }
        }
        const text = (event.message?.content ?? [])
          .filter((block) => block.type === 'text' && typeof block.text === 'string')
          .map((block) => block.text as string)
          .join('');
        if (text !== '') {
          // Authoritative complete turn -- replaces the streamed fragments.
          sink.setText(text);
        }
        this.sinkEnd(event.message?.stop_reason, sink);
        this.sinkUsage(event.message, sink);
        break;
      }
      case 'result': {
        if (event.is_error === true) {
          const detail = typeof event.result === 'string' ? event.result : String(event.subtype ?? 'error');
          throw new LlmError('bad-reply', `The claude CLI reported an error: ${detail.slice(0, 300)}`);
        }
        if (typeof event.result === 'string') {
          sink.setText(event.result);
        }
        if (typeof event.session_id === 'string') {
          sink.sessionRef(event.session_id);
        }
        this.sinkEnd(event.stop_reason, sink);
        this.sinkUsage(event, sink);
        this.sinkWindow(event.modelUsage, sink);
        sink.ended();
        break;
      }
      default:
        break; // tool_use / user / progress events are claude's own loop -- out of scope.
    }
  };

  private streamed(event: StreamEvent['event'], sink: CliEventSink): void {
    if (event?.type === 'content_block_start' && event.content_block?.type === 'thinking') {
      sink.thoughtStarts();
    }
    const delta = event?.type === 'content_block_delta' ? event.delta : undefined;
    if (delta?.type === 'text_delta' && typeof delta.text === 'string') {
      sink.delta(delta.text);
    } else if (delta?.type === 'thinking_delta' && typeof delta.thinking === 'string') {
      sink.reasoning(delta.thinking);
    }
  }

  private sinkEnd(stopReason: unknown, sink: CliEventSink): void {
    if (stopReason === 'max_tokens' || stopReason === CONTEXT_FULL) {
      sink.truncated(stopReason === CONTEXT_FULL);
    }
  }

  private sinkUsage(event: { usage?: unknown } | undefined, sink: CliEventSink): void {
    const { input, output, cacheRead, cacheCreation } = anthropicCounters({ usage: event?.usage });
    const out = {
      ...(input === undefined ? {} : { inputTokens: input }),
      ...(output === undefined ? {} : { outputTokens: output }),
      ...(cacheRead === undefined ? {} : { cacheReadTokens: cacheRead }),
      ...(cacheCreation === undefined ? {} : { cacheCreationTokens: cacheCreation }),
    };
    if (Object.keys(out).length > 0) {
      sink.usage(out);
    }
  }

  /** The window of the model that read the most: the program may ask a small one on the side. */
  private sinkWindow(models: StreamEvent['modelUsage'], sink: CliEventSink): void {
    const read = ({ inputTokens, cacheReadInputTokens, cacheCreationInputTokens }: ModelUsage): number =>
      [inputTokens, cacheReadInputTokens, cacheCreationInputTokens].reduce<number>((sum, count) => sum + (typeof count === 'number' ? count : 0), 0);
    const [main] = Object.values(models ?? {}).filter((entry) => entry !== null).sort((a, b) => read(b) - read(a));
    if (typeof main?.contextWindow === 'number' && main.contextWindow > 0) {
      sink.window(main.contextWindow);
    }
  }
}
