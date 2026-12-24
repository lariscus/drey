/**
 * The one rule for a registration under an id that is taken, in the main process and in the window: it is refused and
 * logged, the earlier one stays, and what the plugin gets back does nothing. A list that may hold several entries of
 * one plugin has no such ids and keeps them all.
 */
export function refuseTaken(log: (message: string) => void, what: string, id: string): () => void {
  log(`${what} "${id}" is already registered; the earlier registration stays`);
  return () => undefined;
}
