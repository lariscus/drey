/** Starts drey-voice. Nothing else starts it, and nothing else than its own handle ends it. */
import { spawn, type ChildProcessByStdio } from 'node:child_process';
import path from 'node:path';
import type { Readable, Writable } from 'node:stream';

export type VoiceChild = ChildProcessByStdio<Writable, Readable, null>;

/** What the program sees of the environment, beside the few names Node adds on Windows: nothing that steers a library. */
const KEPT = ['SystemRoot', 'windir', 'TEMP', 'TMP'];

/**
 * It runs in its own folder, because ggml loads libraries from the current one. What it writes about its errors is not
 * read: a library could name there what is said. It is no process of its own right (`detached`): the system ends it with
 * Drey even where it does not notice that its input closed.
 */
export function spawnVoice(program: string, args: readonly string[]): VoiceChild {
  const env = Object.fromEntries(KEPT.flatMap((name) => (process.env[name] === undefined ? [] : [[name, process.env[name]]])));
  return spawn(program, args, { cwd: path.dirname(program), env, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
}
