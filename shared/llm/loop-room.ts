/**
 * Keeps a tool loop inside the context window of its model, where that is known. Each round sends everything again and
 * what the tools answered besides, so a long loop outgrows any window, and the endpoint then refuses the whole call.
 * Before that, the oldest answers are sent as a line (`short-results.ts`); only where that is not enough the loop ends.
 */
import { MESSAGE_OVERHEAD_TOKENS } from './context-tokens';
import type { ChatMessage, LlmUsage, ToolSpec } from './llm';
import { againOf, shortResults, tokensToClear } from './short-results';
import { PICTURE_TOKENS } from './tool-pictures';

export interface ContextRoom {
  /** The model's context window. */
  readonly contextTokens: number;
  /** Kept free for the answer. */
  readonly replyTokens: number;
}

/** Fewer than the usual four: tool answers are code, JSON and tables, and one token too many ends the call. */
const CHARS_PER_TOKEN = 3;
const tokensOf = (text: string): number => Math.ceil(text.length / CHARS_PER_TOKEN) + MESSAGE_OVERHEAD_TOKENS;

/** The estimate of a message as it is sent, its pictures by their size and not by their bytes. */
const sizeOf = ({ pictures = [], ...message }: ChatMessage): number => tokensOf(JSON.stringify(message)) + pictures.length * PICTURE_TOKENS;

const LEFT_OUT = "This tool ran, but its answer is left out: the model's context window is full.";
/** What a call gets that is not run any more. */
export const NO_ROOM = "Error: not run, because the model's context window is full.";

export class LoopRoom {
  private readonly most: number;
  private readonly toolTokens: number;
  private readonly again: ReadonlySet<string>;
  private used: number;
  private spent = false;

  /** `convo` is the loop's own list: old results in it are replaced, never the messages themselves. */
  constructor(
    room: ContextRoom | undefined,
    private readonly convo: ChatMessage[],
    tools: readonly ToolSpec[],
  ) {
    this.again = againOf(tools);
    this.toolTokens = room === undefined ? 0 : tokensOf(JSON.stringify(tools));
    this.most = room === undefined ? Infinity : room.contextTokens - Math.min(room.replyTokens, Math.floor(room.contextTokens / 2));
    this.used = room === undefined ? 0 : this.estimate();
  }

  /** Nothing more fits: the loop asks for the answer now. */
  get full(): boolean {
    return this.spent;
  }

  /** The endpoint's own count of a round, better than the estimate: what it was sent and what it wrote. */
  counted({ inputTokens, outputTokens = 0, cacheReadTokens = 0, cacheCreationTokens = 0 }: LlmUsage = {}): void {
    if (inputTokens !== undefined) {
      this.used = inputTokens + cacheReadTokens + cacheCreationTokens + outputTokens;
    } else if (this.most !== Infinity) {
      this.used = this.estimate();
    }
  }

  /** A tool's answer as it goes back to the model: whole, or a line in its place once it does not fit with its pictures. */
  take(result: string, pictures = 0): string {
    const needed = tokensOf(result) + pictures * PICTURE_TOKENS;
    this.makeRoom(needed);
    if (this.used + needed <= this.most) {
      this.used += needed;
      return result;
    }
    this.spent = true;
    return result.startsWith('Error:') ? result.slice(0, 300) : LEFT_OUT;
  }

  private estimate(): number {
    return this.toolTokens + this.convo.reduce((sum, message) => sum + sizeOf(message), 0);
  }

  /** Sends old results shorter once the window fills up; those of the round that runs stay whole. */
  private makeRoom(needed: number): void {
    const amount = tokensToClear(this.used + needed, this.most);
    if (amount === 0 || this.spent) {
      return;
    }
    const round = this.convo.map(({ role }) => role).lastIndexOf('assistant');
    const short = shortResults(this.convo.slice(0, round), this.again);
    // The endpoint counted what the estimate only guesses: what is saved counts in its measure.
    const measure = short.size === 0 ? 1 : Math.min(1, this.used / this.estimate());
    let freed = 0;
    for (const [at, message] of short) {
      if (freed >= amount) {
        break;
      }
      freed += (sizeOf(this.convo[at]!) - sizeOf(message)) * measure;
      this.convo[at] = message;
    }
    this.used -= freed;
  }
}
