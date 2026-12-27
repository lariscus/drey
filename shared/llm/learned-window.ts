/**
 * What a provider's refusal says about the window of its model. The window of a hosted model without an entry in Settings
 * is a guess, and a guess above the true size would have every later turn of a long chat refused. So the caller sends
 * once more with about half of it, and the smaller size counts for that model as long as the program runs.
 */
import type { AssemblyManifest } from './context-assembler';

const EXCEEDED =
  /context[ _-]?length|context[ _-]?window|context[ _-]?size|maximum (?:prompt|input|context)|(?:prompt|input|request) (?:is )?too (?:long|large)|too many (?:input |prompt )?tokens|exceeds? the (?:maximum|available|model'?s?) (?:number of tokens|context|input)/i;
/** `maximum context length is 131072 tokens`, `context window of 128,000`. */
const STATED = /context[ _-]?(?:length|window|size)\D{0,24}?(\d{1,3}(?:,\d{3})+|\d{4,8})/i;
/** The size of a prompt is an estimate, and a stated window would be missed by it. */
const MARGIN = 3 / 4;
/** As many rounds of links as an error chain is worth following. */
const CAUSES = 4;

/** Every text an error carries: its message, its detail (the body of the answer) and those of its causes. */
function textOf(error: unknown, depth = 0): string {
  if (typeof error === 'string') {
    return error;
  }
  if (typeof error !== 'object' || error === null || depth > CAUSES) {
    return '';
  }
  const { message, detail, cause } = error as { readonly message?: unknown; readonly detail?: unknown; readonly cause?: unknown };
  return [message, detail].filter((part) => typeof part === 'string').join('\n') + (cause === undefined ? '' : `\n${textOf(cause, depth + 1)}`);
}

/** Whether a call was refused because its prompt is longer than the model's window. */
export const windowExceeded = (error: unknown): boolean => EXCEEDED.test(textOf(error));

/** The windows learned since the program started, by the caller's name of the model and its connection. */
export class LearnedWindows {
  private readonly windows = new Map<string, number>();

  /** The window to build a prompt for: the assumed one, or the smaller one learned. */
  of(model: string, assumed: number): number {
    return Math.min(assumed, this.windows.get(model) ?? assumed);
  }

  /**
   * Learns from the refusal of a prompt that `sent` describes and that was built for `window`: half of the prompt beside
   * what the window had to leave free, or the window the provider names where that is less.
   */
  learn(model: string, window: number, sent: Pick<AssemblyManifest, 'totalTokens' | 'budgetTokens'>, error: unknown): void {
    const half = Math.floor(sent.totalTokens / 2) + window - sent.budgetTokens;
    const stated = Number((STATED.exec(textOf(error))?.[1] ?? '').replaceAll(',', ''));
    const learned = stated > 0 ? Math.min(half, Math.floor(stated * MARGIN)) : half;
    this.windows.set(model, Math.min(learned, this.of(model, learned)));
  }
}
