/**
 * The `fetch` of Drey's main process. Node's own knows neither the proxy the system names, nor a PAC file, nor the
 * Windows login a proxy may want, nor the certificates the system trusts. So an address behind a proxy is asked for by
 * Chromium's network, and every other one by Node as ever.
 */
import { isIP } from 'node:net';
import { defaultLookup, isLocalName, isPrivateAddress, type AddressLookup } from '../../packages/web-tools/src/index';
import type { AskWay, SystemWay } from '../../shared/node/system-way';
import { carriesKey, isRedirect, nextOf, type Sent } from './redirects';

/** One request through these proxies and no other way; a redirect is told, not followed. */
export type SendThrough = (proxies: readonly string[], request: Omit<Sent, 'body'>, body: Uint8Array | null) => Promise<Response>;

/** No proxy answered. */
export class NoProxyThere extends Error {}

/** As many as Node follows. */
const HOPS_MOST = 20;
const NO_PROXY: SystemWay = { proxies: [], direct: true };
const failed = (cause: unknown): TypeError => new TypeError('fetch failed', { cause });

export function systemFetch(node: typeof fetch, way: AskWay, send: SendThrough, lookup: AddressLookup = defaultLookup): typeof fetch {
  /** Texts to a model in his own network cross no other computer, whatever the settings say. */
  const staysHere = async (host: string): Promise<boolean> =>
    isPrivateAddress(host) || (isIP(host) === 0 && (isLocalName(host) || (await lookup(host).catch(() => [])).some(({ address }) => isPrivateAddress(address))));

  const wayTo = async (url: URL): Promise<SystemWay> => {
    if (!/^https?:$/.test(url.protocol)) {
      return NO_PROXY;
    }
    const named = await way(url.href);
    return named.proxies.length > 0 && !(await staysHere(url.hostname.replace(/^\[|\]$/g, ''))) ? named : NO_PROXY;
  };

  /** Null where no proxy is there and the system allows to go without. */
  const through = async ({ proxies, direct }: SystemWay, sent: Sent): Promise<Response | null> => {
    try {
      return await send(proxies, sent, sent.body === 'spent' ? null : sent.body);
    } catch (error) {
      if (direct && error instanceof NoProxyThere) {
        return null;
      }
      sent.signal?.throwIfAborted();
      throw failed(error);
    }
  };

  return async (input, init) => {
    const from = input instanceof Request ? input : null;
    const signal = init?.signal ?? from?.signal ?? null;
    let url = new URL(from?.url ?? String(input));
    let to = await orStopped(wayTo(url), signal);
    const mode = init?.redirect ?? from?.redirect ?? 'follow';
    // Node follows by itself, and takes every key along but `Authorization`.
    if (to.proxies.length === 0 && (mode !== 'follow' || !carriesKey(new Headers(init?.headers ?? from?.headers)))) {
      return node(input, init);
    }
    let sent = await sentOf(input, init, to.proxies.length > 0);
    for (let hop = 0; ; hop++) {
      let answer = to.proxies.length > 0 ? await through(to, sent) : null;
      answer ??= await (sent.body === 'spent' ? node(input, { ...init, redirect: 'manual' }) : node(url.href, { ...init, method: sent.method, headers: sent.headers, body: sent.body as Uint8Array<ArrayBuffer> | null, redirect: 'manual' }));
      if (mode === 'manual' || !isRedirect(answer)) {
        return answer;
      }
      void answer.body?.cancel().catch(() => undefined);
      if (mode === 'error' || hop === HOPS_MOST) {
        throw failed(new Error(mode === 'error' ? 'unexpected redirect' : 'redirect count exceeded'));
      }
      sent = nextOf(sent, answer);
      url = new URL(sent.url);
      to = await orStopped(wayTo(url), signal);
    }
  };
}

/** `read`: a proxy is to get the whole body, a stream too. Else a stream is left for Node, and cannot be sent twice. */
async function sentOf(input: string | URL | Request, init: RequestInit | undefined, read: boolean): Promise<Sent> {
  const signal = init?.signal ?? (input instanceof Request ? input.signal : null);
  const isStream = init?.body instanceof ReadableStream || (init?.body !== null && typeof init?.body === 'object' && Symbol.asyncIterator in init.body) || (input instanceof Request && input.body !== null);
  if (isStream && !read) {
    const from = input instanceof Request ? input : null;
    return { url: from?.url ?? new URL(String(input)).href, method: init?.method ?? from?.method ?? 'GET', headers: new Headers(init?.headers ?? from?.headers), body: 'spent', signal };
  }
  const request = new Request(input, { ...init, ...(isStream ? { duplex: 'half' } : {}) } as RequestInit);
  const body = request.body === null ? null : new Uint8Array(await orStopped(request.arrayBuffer(), signal));
  return { url: request.url, method: request.method, headers: request.headers, body, signal };
}

/** The answer, or the reason of the one who stops the request before it is there. */
function orStopped<T>(work: Promise<T>, signal: AbortSignal | null): Promise<T> {
  if (signal === null) {
    return work;
  }
  return new Promise((resolve, reject) => {
    const stop = (): void => reject(signal.reason);
    if (signal.aborted) {
      stop();
    }
    signal.addEventListener('abort', stop, { once: true });
    void work.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
  });
}
