/**
 * Keeps a tool loop inside the context window of its model, where that is known. Each round sends everything again and
 * what the tools answered besides, so a long loop outgrows any window, and the endpoint then refuses the whole call.
 * Before that, the oldest answers are sent as a line (`short-results.ts`); where that is not enough the loop ends, and
 * what stood stays. It ends too once the model asks again for an answer that was cleared: it needs more at once than fits.
 */
import { MESSAGE_OVERHEAD_TOKENS } from './context-tokens';
import type { ChatMessage, ChatToolCall, LlmUsage, ToolSpec } from './llm';
import { againOf, keptOf, shortResults, tokensToClear } from './short-results';
import { PICTURE_TOKENS } from './tool-pictures';

export interface ContextRoom {
  /** The model's context window. */
  readonly contextTokens: number;
  /** Kept free for the answer. */
  readonly replyTokens: number;
}

/** An answer the model no longer has: the call it answered, or null and so many pictures of a round. */
export interface ClearedAnswer {
  readonly call: ChatToolCall | null;
  readonly pictures: number;
}

/** What the loop's options say to the room. */
interface RoomOptions {
  readonly tools?: readonly ToolSpec[];
  readonly onCleared?: (cleared: ClearedAnswer) => void;
}

/** Fewer than the usual four: tool answers are code, JSON and tables, and one token too many ends the call. */
const CHARS_PER_TOKEN = 3;
const tokensOf = (text: string): number => Math.ceil(text.length / CHARS_PER_TOKEN) + MESSAGE_OVERHEAD_TOKENS;

/** The estimate of a message as it is sent, its pictures by their size and not by their bytes. */
const sizeOf = ({ pictures = [], ...message }: ChatMessage): number => tokensOf(JSON.stringify(message)) + pictures.length * PICTURE_TOKENS;

/** The same call, however its arguments are spaced and ordered. */
function keyOf({ function: { name, arguments: json } }: ChatToolCall): string {
  try {
    const args = JSON.parse(json) as unknown;
    return `${name} ${JSON.stringify(typeof args === 'object' && args !== null ? Object.entries(args).sort(([a], [b]) => (a < b ? -1 : 1)) : args)}`;
  } catch {
    return `${name} ${json}`;
  }
}

const LEFT_OUT = "This tool ran, but its answer is left out: the model's context window is full.";
/** What a call gets that is not run any more. */
export const NO_ROOM = "Error: not run, because the model's context window is full.";

export class LoopRoom {
  private readonly most: number;
  private readonly toolTokens: number;
  private readonly again: ReadonlySet<string>;
  private readonly kept: ReadonlySet<string>;
  /** Where the messages of this loop begin; before them is the chat. */
  private readonly start: number;
  private readonly cleared = new Set<string>();
  /** How often the answer to a call stands whole in this loop. */
  private readonly whole = new Map<string, number>();
  private used: number;
  private spent = false;
  /** A cleared answer was asked for again: nothing more is cleared. */
  private repeated = false;

  /** `convo` is the loop's own list: old results in it are replaced, never the messages themselves. */
  constructor(
    room: ContextRoom | undefined,
    private readonly convo: ChatMessage[],
    private readonly options: RoomOptions,
  ) {
    const tools = options.tools ?? [];
    this.start = convo.length;
    this.again = againOf(tools);
    this.kept = keptOf(tools);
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
  take(call: ChatToolCall, result: string, pictures = 0): string {
    const needed = tokensOf(result) + pictures * PICTURE_TOKENS;
    const key = keyOf(call);
    this.repeated ||= this.cleared.has(key);
    this.makeRoom(needed);
    if (this.used + needed <= this.most) {
      this.used += needed;
      this.whole.set(key, (this.whole.get(key) ?? 0) + 1);
      return result;
    }
    this.spent = true;
    return result.startsWith('Error:') ? result.slice(0, 300) : LEFT_OUT;
  }

  private estimate(): number {
    return this.toolTokens + this.convo.reduce((sum, message) => sum + sizeOf(message), 0);
  }

  /** Sends old results shorter once the window fills up, where `needed` then fits; those of the round that runs stay whole. */
  private makeRoom(needed: number): void {
    const amount = tokensToClear(this.used + needed, this.most);
    if (amount === 0 || this.spent || this.repeated) {
      return;
    }
    const { short, freed } = this.plan(amount);
    if (this.used - freed + needed > this.most) {
      return;
    }
    short.forEach(([at, message]) => this.clear(at, message));
    this.used -= freed;
  }

  /** The oldest results that free `amount`, or all there are. */
  private plan(amount: number): { readonly short: readonly (readonly [number, ChatMessage])[]; readonly freed: number } {
    const round = this.convo.map(({ role }) => role).lastIndexOf('assistant');
    // The endpoint counted what the estimate only guesses: what is saved counts in its measure.
    const measure = Math.min(1, this.used / this.estimate());
    const short: (readonly [number, ChatMessage])[] = [];
    let freed = 0;
    for (const [at, message] of shortResults(this.convo.slice(0, round), this.again, this.kept)) {
      if (freed >= amount) {
        break;
      }
      freed += (sizeOf(this.convo[at]!) - sizeOf(message)) * measure;
      short.push([at, message]);
    }
    return { short, freed };
  }

  private clear(at: number, message: ChatMessage): void {
    const { tool_call_id: id, pictures = [] } = this.convo[at]!;
    const calls = this.convo.slice(0, at).reverse().find(({ role }) => role === 'assistant')?.tool_calls ?? [];
    const gone = id === undefined ? calls : calls.filter((call) => call.id === id);
    this.convo[at] = message;
    gone.forEach((call) => this.cleared.add(keyOf(call)));
    if (at < this.start) {
      return;
    }
    if (id === undefined) {
      this.options.onCleared?.({ call: null, pictures: pictures.length });
      return;
    }
    for (const call of gone) {
      const left = (this.whole.get(keyOf(call)) ?? 1) - 1;
      this.whole.set(keyOf(call), left);
      if (left === 0) {
        this.options.onCleared?.({ call, pictures: 0 });
      }
    }
  }
}
