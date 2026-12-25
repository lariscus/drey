import { searchProgramsOnPathOnly } from '../../../../shared/node/program-search';
import { HostCore } from './host-core';
import { isHostCommand } from './host-messages';
import { NodePtySpawner } from './node-pty-spawner';

/**
 * The PTY host's entry point: the script `PtyHostClient` starts as an
 * Electron `utilityProcess` (ADR-0122). node-pty is loaded here and nowhere
 * else, so a native crash or a flood ends this process, never the main
 * process that saves notes.
 */

searchProgramsOnPathOnly();

interface ParentPortLike {
  on(event: 'message', listener: (event: { data: unknown }) => void): void;
  postMessage(message: unknown): void;
}

const parentPort = (process as unknown as { parentPort?: ParentPortLike }).parentPort;

if (parentPort === undefined) {
  throw new Error('The terminal PTY host must run as an Electron utilityProcess');
}

const port: ParentPortLike = parentPort;
const core = new HostCore(new NodePtySpawner(), (notice) => port.postMessage(notice));

port.on('message', (event) => {
  if (!isHostCommand(event.data)) {
    return;
  }
  if (event.data.type === 'shutdown') {
    void core.dispose().then(() => process.exit(0));
    return;
  }
  core.handle(event.data);
});
