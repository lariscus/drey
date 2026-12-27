import { isIPv6 } from 'node:net';
import { nodeDispatcher, type Dispatcher } from '../../../shared/llm';
import type { SitePass } from '../../../shared/plugin-api/web-tabs';

/**
 * A request that connects to the address its name was checked with, not to what a second lookup answers. It stays
 * Node's `fetch`: only the origin its dispatcher connects to is replaced, and the name goes along as the `Host` header
 * and as the TLS name, so the server and its certificate are judged as before.
 *
 * Where the system names a proxy, Drey's `fetch` (`electron/system-fetch/`) goes through it and leaves the dispatcher
 * alone; the proxy looks the name up. With a proxy from the environment (`NODE_USE_ENV_PROXY`) the proxy
 * looks the name up itself: the address is then checked beforehand, but the connection is not bound to it.
 */
const PROXY_DISPATCHER = 'EnvHttpProxyAgent';

function boundTo(address: string): Dispatcher {
  return {
    dispatch: (options, handler) => {
      const node = nodeDispatcher();
      if (node.constructor.name === PROXY_DISPATCHER) {
        return node.dispatch(options, handler);
      }
      const { origin, headers } = options as { origin: string | URL; headers?: Record<string, string> };
      const url = new URL(origin);
      const port = url.port === '' ? '' : `:${url.port}`;
      const bound = {
        ...options,
        origin: `${url.protocol}//${isIPv6(address) ? `[${address}]` : address}${port}`,
        headers: { ...headers, host: url.host },
        servername: url.hostname,
      };
      return node.dispatch(bound, handler);
    },
  };
}

/** For a name only the proxy knows: without the proxy nothing is reached. */
const NOWHERE: Dispatcher = {
  dispatch: () => {
    throw new Error('this name has no address here');
  },
};

/** `fetchFn` over the addresses the pass was checked with, one after the other until one answers, IPv4 first. */
export async function fetchBound(fetchFn: typeof fetch, pass: SitePass, init: RequestInit): Promise<Response> {
  const url = new URL(pass.url);
  if (pass.addresses.length === 0) {
    return fetchFn(url, { ...init, dispatcher: NOWHERE } as RequestInit);
  }
  let failure: unknown;
  for (const address of [...pass.addresses].sort((a, b) => Number(isIPv6(a)) - Number(isIPv6(b)))) {
    try {
      return await fetchFn(url, { ...init, dispatcher: boundTo(address) } as RequestInit);
    } catch (error) {
      failure = error;
      if (init.signal?.aborted === true) {
        break;
      }
    }
  }
  throw failure;
}
