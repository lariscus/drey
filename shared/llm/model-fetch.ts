/**
 * The one way a request goes to a model, from Drey and from Crew's engine. It carries a prompt and often a key, and
 * both are meant for the configured address. `fetch` would follow a redirect to any other one by itself, with the
 * prompt and with every key header but `Authorization`. So a redirect is followed only to the same address
 * ({@link sameAddress}), with method, body and headers as they were; any other one fails and names its target.
 */
import { keyAddress, sameAddress } from '../config/key-address';
import { untimedFetch } from './untimed-fetch';

const REDIRECTS = new Set([301, 302, 303, 307, 308]);
/** Those that let a request with a body be sent again as it was. */
const KEEP_METHOD = new Set([307, 308]);
/** A slash more or less takes one; more is a circle. */
const MAX_HOPS = 3;

export class ModelRedirectError extends Error {
  override readonly name = 'ModelRedirectError';

  /** `to`: the address to enter in place of `from`; null when the answer names none that would help. */
  constructor(from: string, to: string | null) {
    super(
      to === null
        ? `The server at ${from} redirects without a usable address.`
        : `The server at ${from} redirects to ${to}. Enter ${to} as the address if you trust it.`,
    );
  }
}

/** Asks `url`, which lies under the connection's `address`. `transport`: the plain `fetch` for a short check. */
export async function modelFetch(address: string, url: string, init: RequestInit, transport: typeof fetch = untimedFetch): Promise<Response> {
  let target = url;
  for (let hop = 0; ; hop++) {
    const response = await transport(target, { ...init, redirect: 'manual' });
    if (!REDIRECTS.has(response.status)) {
      return response;
    }
    await response.body?.cancel().catch(() => undefined);
    const next = webTarget(response.headers.get('location'), target);
    if (next !== null && !sameAddress(next.href, url)) {
      throw new ModelRedirectError(keyAddress(address), addressIn(next, url.slice(address.length)));
    }
    if (next === null || hop === MAX_HOPS || !(KEEP_METHOD.has(response.status) || (init.method ?? 'GET') === 'GET')) {
      throw new ModelRedirectError(keyAddress(address), null);
    }
    target = next.href;
  }
}

function webTarget(location: string | null, from: string): URL | null {
  try {
    const url = new URL(location ?? '', from);
    return location !== null && (url.protocol === 'http:' || url.protocol === 'https:') ? url : null;
  } catch {
    return null;
  }
}

/** The address behind a redirect's target: without what the dialect appended (`path`), and without a query, which may hold a secret. */
function addressIn(target: URL, path: string): string {
  const plain = keyAddress(target.origin + target.pathname);
  return plain.endsWith(path) ? plain.slice(0, -path.length) : plain;
}
