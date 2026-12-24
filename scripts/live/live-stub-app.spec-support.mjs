/**
 * The stand-in for a Drey build in `live-switch.process.spec.mjs`: started by the launcher in place of
 * `electron.exe <slot>`, it does what its slot's `stub.json` says — `ok` writes the ready marker the way
 * `electron/live/live-ready.ts` does and stays until it is ended, `exit` ends at once with code 3, `hang` never
 * gets ready.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const slot = process.argv[2];
const { mode } = JSON.parse(readFileSync(path.join(slot, 'stub.json'), 'utf8'));
if (mode === 'exit') {
  process.exit(3);
}
if (mode === 'ok') {
  const home = process.env.DREY_LIVE_HOME;
  const build = process.env.DREY_LIVE_BUILD;
  mkdirSync(path.join(home, 'ready'), { recursive: true });
  writeFileSync(path.join(home, 'ready', `${build}.json`), JSON.stringify({ build, pid: process.pid, failedPlugins: [], trial: process.env.DREY_LIVE_TRIAL ?? null }));
}
setInterval(() => undefined, 1000);
