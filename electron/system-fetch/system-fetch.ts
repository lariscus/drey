/**
 * The `fetch` of Drey's main process. Node's own knows neither the proxy the system names, nor a PAC file, nor the
 * Windows login a proxy may want, nor the certificates the system trusts. So an address behind a proxy is asked for by
 * Chromium's network, and every other one by Node as ever.
 */
import { isIP } from 'node:net';
import { isLocalName, isPrivateAddress } from '../../packages/web-tools/src/index';
import type { AskWay } from '../../shared/node/system-way';

/** One request through these proxies and no other way; a redirect is told, not followed. */
export type SendThrough = (proxies: readonly string[], request: Request, body: Uint8Array | null) => Promise<Response>;

/** No proxy answered. */
export class NoProxyThere extends Error {}

/** As many as Node follows. */
const HOPS_MOST = 20;
const REDIRECTS = new Set([301, 302, 303, 307, 308]);
/** What is meant for one address only. */
const OWN_TO_ADDRESS = ['authorization', 'cookie', 'proxy-authorization'];

/** Texts to a model in his own network cross no other computer, whatever the settings say. */
function staysHere(url: URL): boolean {
  const host = url.hostname.replace(/^\[|\]$/g, '');
  return isPrivateAddress(host) || (isIP(host) === 0 && isLocalName(host));
}

export function systemFetch(node: typeof fetch, way: AskWay, send: SendThrough): typeof fetch {
  const one = async (request: Request, body: Uint8Array | null): Promise<Response | null> => {
    const url = new URL(request.url);
    if (!/^https?:$/.test(url.protocol) || staysHere(url)) {
      return null;
    }
    const { proxies, direct } = await way(request.url);
    if (proxies.length === 0) {
      return null;
    }
    request.signal.throwIfAborted();
    try {
      return await send(proxies, request, body);
    } catch (error) {
      if (direct && error instanceof NoProxyThere) {
        return null;
      }
      request.signal.throwIfAborted();
      throw new TypeError('fetch failed', { cause: error });
    }
  };

  return async (input, init) => {
    let request = new Request(input instanceof Request ? input.clone() : input, init);
    let body = request.body === null ? null : new Uint8Array(await request.clone().arrayBuffer());
    for (let hop = 0; ; hop++) {
      const answer = await one(request, body);
      if (answer === null) {
        return hop === 0 ? node(input, init) : node(request);
      }
      const to = REDIRECTS.has(answer.status) ? answer.headers.get('location') : null;
      if (to === null || request.redirect === 'manual') {
        return answer;
      }
      if (request.redirect === 'error' || hop === HOPS_MOST) {
        throw new TypeError('fetch failed', { cause: new Error(request.redirect === 'error' ? 'unexpected redirect' : 'redirect count exceeded') });
      }
      request = next(request, body, answer.status, new URL(to, request.url));
      body = request.body === null ? null : body;
    }
  };
}

function next(from: Request, body: Uint8Array | null, status: number, to: URL): Request {
  const headers = new Headers(from.headers);
  if (to.origin !== new URL(from.url).origin) {
    OWN_TO_ADDRESS.forEach((name) => headers.delete(name));
  }
  const asGet = (status === 303 && from.method !== 'HEAD') || (status < 303 && from.method === 'POST');
  if (asGet) {
    ['content-type', 'content-length'].forEach((name) => headers.delete(name));
  }
  return new Request(to, { method: asGet ? 'GET' : from.method, headers, redirect: from.redirect, signal: from.signal, ...(asGet || body === null ? {} : { body: Buffer.from(body) }) });
}
