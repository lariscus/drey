import { userEnvironment } from '../../../shared/node/program-search';

/**
 * Variables Drey's own process carries that must not reach a shell
 * (ADR-0122): Electron's Node switch would turn any Electron
 * app started from the terminal into plain Node, and `DREY_*` holds Drey's
 * dev and test switches — the dev-server URL `DREY_RENDERER_URL` among them.
 */
const REMOVED_NAMES = new Set(['ELECTRON_RUN_AS_NODE', 'ELECTRON_NO_ATTACH_CONSOLE', 'ELECTRON_NO_ASAR']);
const REMOVED_PREFIX = 'DREY_';

/**
 * The environment a shell starts with: the owner's own, minus Drey's
 * variables. Names compare case-insensitively (Windows' environment does).
 * Keys with an undefined value are dropped.
 */
export function shellEnvironment(source: NodeJS.ProcessEnv): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [name, value] of Object.entries(userEnvironment(source))) {
    if (value === undefined) {
      continue;
    }
    const upper = name.toUpperCase();
    if (REMOVED_NAMES.has(upper) || upper.startsWith(REMOVED_PREFIX)) {
      continue;
    }
    result[name] = value;
  }
  return result;
}
