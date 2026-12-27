/**
 * What a call had done when it failed: its tools may have written files by then, and the caller has to be able to show
 * that. It rides on the error, so a caller that does not ask for it sees the failure as before.
 */
import type { LlmChatResult } from './llm';

const KEY = 'partialResult';

/** `error` with what was there before it; nothing is added where no tool had run. */
export function withPartial(error: unknown, partial: LlmChatResult): unknown {
  if (error instanceof Error && (partial.toolTrace?.length ?? 0) > 0) {
    Object.defineProperty(error, KEY, { value: partial, configurable: true });
  }
  return error;
}

/** What the call that ended with `error` had done; null: no tool had run. */
export const partialOf = (error: unknown): LlmChatResult | null => (error instanceof Error ? ((error as { readonly [KEY]?: LlmChatResult })[KEY] ?? null) : null);
