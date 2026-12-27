/**
 * The token estimate the context assembler budgets with (req-540): four
 * characters a token, rounded up — no tokenizer, because the provider is
 * not known here and its count differs per model anyway. It is a planning
 * figure; the provider's own count is what the Details of an answer and the turn
 * manifest's `usage` record.
 */

/** Characters per token of the estimate. */
export const CHARS_PER_TOKEN = 4;
/** What one message's framing (role, separators) adds to the estimate. */
export const MESSAGE_OVERHEAD_TOKENS = 4;

/** The estimated tokens of `text`. */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / CHARS_PER_TOKEN);
}
