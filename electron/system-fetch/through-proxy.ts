/** One request by Chromium's network through given proxies. Chromium gives a proxy the Windows login by itself. */
import type { Net, Session } from 'electron';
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
  return async (proxies, request, body) => {
    const session = await storeOf(proxies.join(','));
    return new Promise<Response>((resolve, reject) => {
      const asked = net.request({ url: request.url, method: request.method, headers: Object.fromEntries(request.headers), session, redirect: 'manual', credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer' });
      const stop = (): void => {
        reject(request.signal.reason);
        asked.abort();
      };
      request.signal.addEventListener('abort', stop, { once: true });
      asked.on('error', (error) => reject(error.message.includes('ERR_PROXY_CONNECTION_FAILED') ? new NoProxyThere(error.message) : error));
      asked.on('redirect', (status, _method, location, headers) => {
        resolve(answerOf(request, null, status, { ...headers, location }));
        asked.abort();
      });
      asked.on('response', (answer) => {
        const { statusCode: status, headers } = answer;
        const bytes = NO_BODY.has(status) || request.method === 'HEAD' ? null : streamOf(answer as unknown as AsyncIterable<Uint8Array>, request.signal, () => asked.abort());
        resolve(answerOf(request, bytes, status, headers));
      });
      if (body !== null) {
        asked.write(Buffer.from(body));
      }
      asked.end();
    });
  };
}

async function setUp(session: Session, proxyRules: string): Promise<Session> {
  await session.setProxy({ mode: 'fixed_servers', proxyRules, proxyBypassRules: '<-loopback>' });
  return session;
}

function answerOf(request: Request, body: ReadableStream<Uint8Array> | null, status: number, heads: Record<string, string | string[]>): Response {
  const headers = new Headers();
  for (const [name, value] of Object.entries(heads)) {
    if (!OF_THE_PACKED.has(name.toLowerCase())) {
      [value].flat().forEach((one) => headers.append(name, one));
    }
  }
  return Object.defineProperty(new Response(body, { status, headers }), 'url', { value: request.url });
}

function streamOf(answer: AsyncIterable<Uint8Array>, signal: AbortSignal, end: () => void): ReadableStream<Uint8Array> {
  const parts = answer[Symbol.asyncIterator]();
  return new ReadableStream<Uint8Array>({
    start: (to) => signal.addEventListener('abort', () => to.error(signal.reason), { once: true }),
    pull: async (to) => {
      const { done, value } = await parts.next();
      if (signal.aborted) {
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
