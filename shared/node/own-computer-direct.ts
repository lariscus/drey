/**
 * Drey's window, Drey Service and its parts talk to each other over 127.0.0.1, with a key. Under `NODE_USE_ENV_PROXY`
 * Node's `fetch` hands such a request, the key included, to the proxy the environment names; so do many programs Drey
 * starts and gives the address of a server of its own. Both leave out what `NO_PROXY` holds, and read it at the request.
 */
const OWN_COMPUTER = ['127.0.0.1', 'localhost'];
const PROXIES = ['http_proxy', 'HTTP_PROXY', 'all_proxy', 'ALL_PROXY'];
/** The lower-case one counts where both are there; on Windows they are one. */
const EXCEPTED = ['no_proxy', 'NO_PROXY'];

/** Called before the first request of a process; the programs it starts inherit it. */
export function keepOwnComputerDirect(env: NodeJS.ProcessEnv = process.env): void {
  const said = EXCEPTED.map((name) => env[name]).find((value) => value !== undefined) ?? '';
  const names = said.split(/[\s,]+/).filter((name) => name !== '');
  if (names.includes('*') || PROXIES.every((name) => (env[name] ?? '') === '')) {
    return;
  }
  const all = [...new Set([...names, ...OWN_COMPUTER])].join(',');
  EXCEPTED.forEach((name) => (env[name] = all));
}
