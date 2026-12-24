/**
 * Two small helpers of the reply handling in `chat-engine.ts`: whether a
 * rejection is the user's Cancel, and the normal form of a whole-document
 * reply. They lived in the Actions engine until req-481 removed it.
 */

/**
 * Whether a rejection is "the user pressed Cancel". The abort surfaces as
 * an `AbortError` from the base transport's fetch.
 */
export function isAbort(error: unknown): boolean {
  return error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError');
}

/** Strip an outer ```/```markdown fence a model may add, normalise EOL, one trailing newline. */
export function normalizeDoc(text: string): string {
  let out = text.replace(/\r\n/g, '\n').trim();
  const fence = /^```(?:markdown|md)?\n([\s\S]*?)\n```$/.exec(out);
  if (fence) {
    out = fence[1].trim();
  }
  return `${out}\n`;
}
