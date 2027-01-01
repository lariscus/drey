import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { meetHost, type HostLink } from './host-link';
import { removeHostRecord, writeHostRecord, type HostRecord } from './host-record';

/** A virus scanner looks through a program at its first start. */
const START_MS = 15_000;
const AGAIN_MS = 100;
/** What the host's own process needs of the environment; each shell's comes with the shell. */
const HOST_ENV = ['SystemRoot', 'windir', 'TEMP', 'TMP', 'TMPDIR', 'PATH', 'Path', 'HOME', 'USERPROFILE', 'LD_LIBRARY_PATH'];

/** A name nobody can guess; elsewhere than on Windows in a folder only this user may enter. */
function newAddress(): string {
  const name = `drey-terminal-${randomBytes(16).toString('hex')}`;
  return process.platform === 'win32' ? `\\\\.\\pipe\\${name}` : path.join(mkdtempSync(path.join(process.env['XDG_RUNTIME_DIR'] ?? tmpdir(), 'drey-terminal-')), 'pipe');
}

/** The folder of the socket goes with the host; on Windows there is none. */
export function removeAddress(address: string): void {
  if (process.platform !== 'win32') {
    rmSync(address, { force: true });
    try {
      rmdirSync(path.dirname(address));
    } catch {
      // Gone already, or not empty and so not ours.
    }
  }
}

function hostEnvironment(from: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return { ...Object.fromEntries(HOST_ENV.flatMap((name) => (from[name] === undefined ? [] : [[name, from[name]]]))), ELECTRON_RUN_AS_NODE: '1' };
}

export interface StartedHost {
  readonly record: HostRecord;
  readonly link: HostLink;
}

/**
 * Starts the host as a process of its own, which goes on without its starter, and connects to it. `mayStay` decides
 * once it runs; a host that may not stay, or that nobody reaches, ends again.
 */
export async function startHost(script: string, folder: string, mayStay: (record: HostRecord) => Promise<string | null>): Promise<StartedHost> {
  const address = newAddress();
  const key = randomBytes(32).toString('hex');
  const child = spawn(process.execPath, [script], { cwd: folder, env: hostEnvironment(process.env), detached: true, windowsHide: true, stdio: ['pipe', 'ignore', 'ignore'] });
  const gone = new Promise<never>((_resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (code) => reject(new Error(`the terminal host ended at its start (${code})`)));
  });
  gone.catch(() => undefined);
  child.stdin.on('error', () => undefined);
  child.stdin.end(JSON.stringify({ address, key }));
  child.unref();
  try {
    const record: HostRecord = { pid: child.pid ?? 0, address, key, files: [process.execPath, script] };
    // Before it answers: a service that is ended meanwhile leaves no host that nobody can find.
    await writeHostRecord(folder, record);
    const link = await Promise.race([reach(record), gone]);
    const refusal = await mayStay(record);
    if (refusal !== null) {
      throw new Error(refusal);
    }
    return { record, link };
  } catch (error) {
    child.kill();
    removeAddress(address);
    await removeHostRecord(folder);
    throw error;
  }
}

async function reach(record: HostRecord): Promise<HostLink> {
  for (const until = Date.now() + START_MS; Date.now() < until; ) {
    const link = await meetHost(record, { role: 'service' });
    if (link !== null) {
      return link;
    }
    await new Promise((resolve) => setTimeout(resolve, AGAIN_MS));
  }
  throw new Error('the terminal host did not answer');
}
