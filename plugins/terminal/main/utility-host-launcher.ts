import { utilityProcess } from 'electron';
import path from 'node:path';
import type { HostCommand } from './pty-host/host-messages';
import type { HostConnection, HostLauncher } from './host-connection';

/**
 * Starts the PTY host as an Electron `utilityProcess` (ADR-0122) — a Node
 * child of the main process with its own crash domain. Its entry is the
 * compiled `pty-host/host-entry.js` beside this file. Every shell's
 * environment travels with its spawn request; the host's own stderr goes to
 * the plugin log, so a crash leaves its reason behind.
 */
export class UtilityHostLauncher implements HostLauncher {
  constructor(private readonly log: (message: string) => void = () => undefined) {}

  start(): Promise<HostConnection> {
    const child = utilityProcess.fork(path.join(__dirname, 'pty-host', 'host-entry.js'), [], {
      serviceName: 'Drey terminal host',
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf8').trim();
      if (text !== '') {
        this.log(`terminal host: ${text}`);
      }
    });
    return Promise.resolve({
      get pid(): number | undefined {
        return child.pid;
      },
      postMessage: (message: HostCommand) => child.postMessage(message),
      onMessage: (listener) => void child.on('message', listener),
      onExit: (listener) => void child.on('exit', listener),
      kill: () => void child.kill(),
    });
  }
}
