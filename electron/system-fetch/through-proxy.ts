/** One request by Chromium's network through given proxies. Chromium gives a proxy the Windows login by itself. */
import type { IncomingMessage, Net, Session } from 'electron';
import { NoProxyThere, type SendThrough } from './system-fetch';

export interface Chromium {
  readonly net: Pick<Net, 'request'>;
  /** A store in memory, one for each list of proxies. */
  readonly store: (name: string) => Session;
}

const NO_BODY = new Set([204, 205, 304]);
/** Chromium has unpacked the body already. */
const OF_THE_PACKED = new Set(['content-encoding', 'content-length', 'transfer-encoding']);

export function throughProxy({ net, store }: Chromium): SendThrough {
  const stores = new Map<string, Promise<Session>>();
  const storeOf = (rules: string): Promise<Session> => {
    const made = stores.get(rules) ?? setUp(store(`through ${rules}`), rules);
    stores.set(rules, made);
    return made;
  };
  return async (proxies, { url, method, headers, signal }, body) => {
    const session = await storeOf(proxies.join(','));
    signal?.throwIfAborted();
    return new Promise<Response>((resolve, reject) => {
      const asked = net.request({ url, method, headers: Object.fromEntries(headers), session, redirect: 'manual', credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer' });
      /** What a server writes may be nothing a `Response` can be made of; thrown in an event it would end Drey. */
      const answered = (make: () => Response): void => {
        try {
          resolve(make());
        } catch (error) {
          reject(error);
          asked.abort();
        }
      };
      const stop = (): void => {
        reject(signal?.reason);
        asked.abort();
      };
      signal?.addEventListener('abort', stop, { once: true });
      asked.on('error', (error) => reject(error.message.includes('ERR_PROXY_CONNECTION_FAILED') ? new NoProxyThere(error.message) : error));
      asked.on('redirect', (status, _method, location, heads) => {
        answered(() => answerOf(url, null, status, { ...heads, location }));
        asked.abort();
      });
      asked.on('response', (answer) => {
        answer.on('error', () => undefined); // the stream tells of it, where one is read
        const isEmpty = NO_BODY.has(answer.statusCode) || method === 'HEAD';
        answered(() => answerOf(url, isEmpty ? null : streamOf(answer, signal, () => asked.abort()), answer.statusCode, answer.headers));
      });
      if (body !== null) {
        asked.write(Buffer.from(body));
      }
      asked.end();
    });
  };
}

async function setUp(session: Session, proxyRules: string): Promise<Session> {
  // Without this Chromium holds plain text back until it has 512 bytes to guess its kind from.
  session.webRequest.onHeadersReceived(({ responseHeaders, statusLine }, go) => go({ statusLine, responseHeaders: { ...responseHeaders, 'X-Content-Type-Options': ['nosniff'] } }));
  await session.setProxy({ mode: 'fixed_servers', proxyRules, proxyBypassRules: '<-loopback>' });
  return session;
}

/** As `fetch` gives a head: each byte a character. Electron has read the bytes as UTF-8. */
const asBytes = (value: string): string => Buffer.from(value, 'utf8').toString('latin1');

function answerOf(url: string, body: ReadableStream<Uint8Array> | null, status: number, heads: Record<string, string | string[]>): Response {
  const headers = new Headers();
  for (const [name, value] of Object.entries(heads)) {
    if (!OF_THE_PACKED.has(name.toLowerCase())) {
      [value].flat().forEach((one) => headers.append(name, asBytes(one)));
    }
  }
  return Object.defineProperty(new Response(body, { status, headers }), 'url', { value: url });
}

function streamOf(answer: IncomingMessage, signal: AbortSignal | null, end: () => void): ReadableStream<Uint8Array> {
  const parts = (answer as unknown as AsyncIterable<Uint8Array>)[Symbol.asyncIterator]();
  return new ReadableStream<Uint8Array>({
    start: (to) => signal?.addEventListener('abort', () => to.error(signal.reason), { once: true }),
    pull: async (to) => {
      const { done, value } = await parts.next();
      if (signal?.aborted === true) {
        return;
      }
      if (done === true) {
        to.close();
      } else {
        to.enqueue(value);
      }
    },
    cancel: end,
  });
}
