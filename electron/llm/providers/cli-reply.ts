/**
 * One CLI call's answer while it arrives: stdout as lines, each through the CLI's own dialect, and what the dialect
 * made of them. A program that ends well without having said that its answer is over has not answered.
 */
import type { LlmChatResult, LlmUsage } from '../../../shared/llm';
import { LlmError } from '../llm-errors';

/** What a concrete CLI provider's line handler feeds back while parsing. */
export interface CliEventSink {
  /** One incremental text piece (already gated on the caller having passed onDelta). */
  delta(text: string): void;
  /** A block of the model's own thinking begins. */
  thoughtStarts(): void;
  /** One piece of that thinking; never part of the reply. */
  reasoning(text: string): void;
  /** A whole block of thinking; counts only when none of it came in pieces. */
  thought(text: string): void;
  /** Replaces the authoritative reply text (a complete assistant/result event). */
  setText(text: string): void;
  /** The provider-side session handle (`--resume` for the next call). */
  sessionRef(id: string): void;
  /** Token accounting, when the event carries it. */
  usage(usage: LlmUsage): void;
  /** The context window of the model that answered. */
  window(tokens: number): void;
  /** The answer ends early; `contextFull`: the context window ended it. */
  truncated(contextFull?: boolean): void;
  /** The event that ends an answer arrived. */
  ended(): void;
}

/**
 * One stdout line, JSON or plain text by dialect. May throw an `LlmError`
 * for a dialect-level failure (a CLI-reported error result) -- the base
 * turns that into the chat rejection.
 */
export type CliLineHandler = (line: string, sink: CliEventSink) => void;

export class CliReply {
  private buffer = '';
  private text = '';
  private thinking = '';
  private inPieces = false;
  private session: string | undefined;
  private counted: LlmUsage | undefined;
  private windowTokens: number | undefined;
  private cut = false;
  private full = false;
  private over = false;

  constructor(
    private readonly exe: string,
    private readonly handleLine: CliLineHandler,
    private readonly onDelta: ((text: string) => void) | undefined,
    private readonly onReasoning?: (text: string) => void,
  ) {}

  private readonly sink: CliEventSink = {
    delta: (text) => this.onDelta?.(text),
    thoughtStarts: () => this.nextThought(),
    reasoning: (text) => {
      this.inPieces = true;
      this.think(text);
    },
    thought: (text) => {
      if (!this.inPieces) {
        this.nextThought();
        this.think(text);
      }
    },
    setText: (text) => (this.text = text),
    sessionRef: (id) => (this.session = id),
    usage: (usage) => (this.counted = usage),
    window: (tokens) => (this.windowTokens = tokens),
    truncated: (contextFull) => {
      this.cut = true;
      this.full ||= contextFull === true;
    },
    ended: () => (this.over = true),
  };

  /** A piece of stdout; throws what the dialect throws. */
  feed(chunk: string): void {
    const lines = (this.buffer + chunk).split('\n');
    this.buffer = lines.pop() ?? '';
    for (const line of lines) {
      this.line(line);
    }
  }

  /** The answer, once the program ended well; a last line without its line break still counts. */
  result(): LlmChatResult {
    this.line(this.buffer);
    this.buffer = '';
    if (!this.over) {
      throw new LlmError('bad-reply', `${this.exe} ended before its answer was complete. Send the message again.`);
    }
    return {
      text: this.text,
      ...(this.thinking.trim() !== '' ? { reasoning: this.thinking.trim() } : {}),
      ...(this.session !== undefined ? { sessionRef: this.session } : {}),
      ...(this.counted !== undefined ? { usage: this.counted } : {}),
      ...(this.windowTokens !== undefined ? { contextWindow: this.windowTokens } : {}),
      ...(this.cut ? { truncated: true } : {}),
      ...(this.full ? { contextFull: true as const } : {}),
    };
  }

  private think(text: string): void {
    if (text !== '') {
      this.thinking += text;
      this.onReasoning?.(text);
    }
  }

  /** Blocks of thinking stand apart by a blank line. */
  private nextThought(): void {
    if (this.thinking !== '' && !this.thinking.endsWith('\n\n')) {
      this.think('\n\n');
    }
  }

  private line(raw: string): void {
    const line = raw.replace(/\r$/, '');
    if (line.trim() !== '') {
      this.handleLine(line, this.sink);
    }
  }
}
