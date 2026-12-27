import { net, session } from 'electron';
import { systemWay } from '../../shared/node/system-way';
import { systemFetch } from './system-fetch';
import { throughProxy } from './through-proxy';

/** For every `fetch` of the main process, plugins and packages included. */
export function installSystemFetch(): void {
  globalThis.fetch = systemFetch(globalThis.fetch, systemWay(session.defaultSession), throughProxy({ net, store: (name) => session.fromPartition(name, { cache: false }) }));
}
