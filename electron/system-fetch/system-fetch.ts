/**
 * The `fetch` of Drey's main process. Node's own knows neither the proxy the system names, nor a PAC file, nor the
 * Windows login a proxy may want, nor the certificates the system trusts. So an address behind a proxy is asked for by
 * Chromium's network, and every other one by Node as ever.
 */
import { isIP } from 'node:net';
import { defaultLookup, isLocalName, isPrivateAddress, type AddressLookup } from '../../packages/web-tools/src/index';
import type { AskWay, SystemWay } from '../../shared/node/system-way';
import { isRedirect, nextOf, type Sent } from './redirects';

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

  /** Each address a redirect leads to may have another way, so none is followed unseen. */
  return async (input, init) => {
    const from = input instanceof Request ? input : null;
    const signal = init?.signal ?? from?.signal ?? null;
    let to = await orStopped(wayTo(new URL(from?.url ?? String(input))), signal);
    const mode = init?.redirect ?? from?.redirect ?? 'follow';
    if (to.proxies.length === 0 && mode !== 'follow') {
      return node(input, init);
    }
    const again = to.proxies.length === 0 && from !== null && from.body !== null ? from.clone() : input;
    /** Null: Node gets the request as it came. */
    let sent = to.proxies.length > 0 ? await sentOf(input, init, true) : null;
    for (let hop = 0; ; hop++) {
      let answer = to.proxies.length > 0 && sent !== null ? await through(to, sent) : null;
      answer ??= await (sent === null ? node(input, { ...init, redirect: 'manual' }) : node(sent.url, asInit(sent, init)));
      if (mode === 'manual' || !isRedirect(answer)) {
        return hop === 0 ? answer : Object.defineProperty(answer, 'redirected', { value: true });
      }
      void answer.body?.cancel().catch(() => undefined);
      if (mode === 'error' || hop === HOPS_MOST) {
        throw failed(new Error(mode === 'error' ? 'unexpected redirect' : 'redirect count exceeded'));
      }
      sent = nextOf(sent ?? (await sentOf(again, init, false)), answer);
      to = await orStopped(wayTo(new URL(sent.url)), signal);
    }
  };
}

const asInit = ({ method, headers, body, signal }: Sent, init: RequestInit | undefined): RequestInit => ({ ...init, method, headers, body: body as Uint8Array<ArrayBuffer> | null, signal, redirect: 'manual' });

/** `whole`: a stream is read to its end, for a proxy. Else Node has read it already, and it cannot be sent twice. */
async function sentOf(input: string | URL | Request, init: RequestInit | undefined, whole: boolean): Promise<Sent> {
  const { body: given, ...rest } = init ?? {};
  const isStream = given instanceof ReadableStream || (typeof given === 'object' && given !== null && Symbol.asyncIterator in given);
  const isSpent = isStream && !whole;
  const request = new Request(input, isSpent ? rest : ({ ...init, ...(isStream ? { duplex: 'half' } : {}) } as RequestInit));
  const signal = init?.signal ?? (input instanceof Request ? input.signal : null);
  const body = request.body === null ? null : new Uint8Array(await orStopped(request.arrayBuffer(), signal));
  return { url: request.url, method: request.method, headers: request.headers, body: isSpent ? 'spent' : body, signal };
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
