import { spawn } from 'node:child_process';
import path from 'node:path';
import { killTree } from '../../shared/node/process-tree';

/** Windows brings one that reads zip files too; one of Git's on PATH does not. */
export const TAR = process.platform === 'win32' ? path.join(process.env['SystemRoot'] ?? 'C:\\Windows', 'System32', 'tar.exe') : 'tar';

export interface RunOptions {
  readonly cwd: string;
  readonly env: NodeJS.ProcessEnv;
  /** Ends the program and everything it started. */
  readonly signal: AbortSignal;
  readonly onLine?: (line: string) => void;
}

/** A program ended with an error; `lines` are the last it said. */
export class ProgramFailed extends Error {
  constructor(
    program: string,
    readonly lines: readonly string[],
  ) {
    super(lines.at(-1) ?? `${program} ended with an error.`);
  }
}

const KEPT = 40;

/** Runs a program to its end. It is over with every process it started when this settles. */
export async function runProgram(program: string, args: readonly string[], { cwd, env, signal, onLine }: RunOptions): Promise<void> {
  signal.throwIfAborted();
  // Of its own group outside Windows, so that ending it reaches what it started.
  const child = spawn(program, [...args], { cwd, env, windowsHide: true, detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'] });
  const lines: string[] = [];
  for (const stream of [child.stdout, child.stderr]) {
    let rest = '';
    stream.setEncoding('utf8').on('data', (chunk: string) => {
      const parts = (rest + chunk).split(/\r?\n/);
      rest = parts.pop()!;
      for (const line of parts.map((part) => part.trim()).filter((part) => part !== '')) {
        lines.push(line);
        lines.splice(0, lines.length - KEPT);
        onLine?.(line);
      }
    });
  }
  const stop = (): void => killTree(child);
  signal.addEventListener('abort', stop, { once: true });
  try {
    const code = await new Promise<number | null>((resolve, reject) => {
      child.once('error', reject);
      child.once('close', resolve);
    });
    signal.throwIfAborted();
    if (code !== 0) {
      throw new ProgramFailed(program, lines);
    }
  } finally {
    signal.removeEventListener('abort', stop);
  }
}
