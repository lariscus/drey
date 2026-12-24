/**
 * The `fetch` of every request that waits for a model's text (ADR-0014: no time limit, the owner stops it). Node's
 * own `fetch` ends a request after 300 s without response headers and again after 300 s between two chunks of a body;
 * a slow model is silent for longer than that. Here both limits are off, for this request only.
 *
 * It stays Node's `fetch` over the connections Node uses anyway, so TLS, redirects, a proxy from the environment,
 * streaming and the caller's signal behave as everywhere else. The one thing added is the request's `dispatcher`,
 * which hands the request on with both limits at 0. What still ends an attempt is the time to open the connection
 * (10 s): that is a server that is not there, not a model that thinks.
 *
 * A short check (a model list, a connection test) uses the plain `fetch` with a limit of its own.
 */

/** The part of undici's `Dispatcher` this needs. */
export interface Dispatcher {
  dispatch(options: object, handler: unknown): boolean;
}

/** Where Node keeps the dispatcher its `fetch` uses, the newest name first. */
const GLOBAL_DISPATCHER = ['undici.globalDispatcher.2', 'undici.globalDispatcher.1'].map((name) => Symbol.for(name));

/** Node sets it when `fetch` first runs, so it is read per request, never at load. */
export function nodeDispatcher(): Dispatcher {
  const slots = globalThis as unknown as Record<symbol, Dispatcher | undefined>;
  const found = GLOBAL_DISPATCHER.map((name) => slots[name]).find((dispatcher) => dispatcher !== undefined);
  if (found === undefined) {
    // A Node that keeps it elsewhere would silently bring the limit back.
    throw new Error('This Node offers no fetch dispatcher, so the request cannot run as it must.');
  }
  return found;
}

const UNTIMED: Dispatcher = {
  dispatch: (options, handler) => nodeDispatcher().dispatch({ ...options, headersTimeout: 0, bodyTimeout: 0 }, handler),
};

export const untimedFetch: typeof fetch = (input, init) => fetch(input, { ...init, dispatcher: UNTIMED } as RequestInit);
