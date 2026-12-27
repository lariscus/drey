/**
 * One request to the web, by the network stack of Electron: it takes the proxy of the system, as Drey's own update does.
 * It carries no cookie and no sign-in, and keeps nothing in the cache. A redirect is told, never followed.
 */
import type { Net } from 'electron';

export interface WebAnswer {
  readonly status: number;
  /** Where the server sends the request instead. */
  readonly location: string | null;
  /** `Content-Length`; null when the answer does not say it. */
  readonly length: number | null;
  /** `Content-Range` of a part. */
  readonly range: string | null;
  readonly body: AsyncIterable<Uint8Array>;
}

/** Asks for `url`; the signal ends the request and its body. */
export type AskWeb = (url: string, headers: Readonly<Record<string, string>>, signal: AbortSignal) => Promise<WebAnswer>;

async function* nothing(): AsyncIterable<Uint8Array> {
  // A redirect has no body.
}

const numberOf = (value: string | null): number | null => (value !== null && /^\d+$/.test(value) ? Number(value) : null);
const first = (value: string | string[] | undefined): string | null => (Array.isArray(value) ? value[0] : value) ?? null;

/** `net` of Electron: the module itself exists only in its main process. */
export const webOf = (net: Pick<Net, 'request'>): AskWeb => (url, headers, signal) =>
  new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const request = net.request({ url, headers: { ...headers }, redirect: 'manual', credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer' });
    const stop = (): void => {
      request.abort();
      reject(new Error('the request was ended'));
    };
    signal.addEventListener('abort', stop, { once: true });
    // Its `close` says nothing about the answer: Electron sends it as soon as the request itself is out.
    // Stays for the whole request: one that ends after its answer reports here once more.
    request.on('error', reject);
    request.on('redirect', (status, _method, location) => {
      resolve({ status, location, length: null, range: null, body: nothing() });
      request.abort();
    });
    request.on('response', (answer) => {
      const { 'content-length': length, 'content-range': range } = answer.headers;
      resolve({ status: answer.statusCode, location: null, length: numberOf(first(length)), range: first(range), body: answer as unknown as AsyncIterable<Uint8Array> });
    });
    request.end();
  });
