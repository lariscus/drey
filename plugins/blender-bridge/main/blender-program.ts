/**
 * Finding and starting the Blender program (req-638): the configured one,
 * else the newest `Blender <version>\blender.exe` under Program Files. A
 * .blend opens as Blender's own window (ADR-0066) — no shell, the file as
 * one argument.
 */
import { spawn } from 'node:child_process';
import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { userEnvironment } from '../../../shared/node/program-search';

function versionOf(folder: string): number[] {
  return (/(\d+(?:\.\d+)*)/.exec(folder)?.[1] ?? '0').split('.').map(Number);
}

function newer(a: number[], b: number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d !== 0) {
      return d;
    }
  }
  return 0;
}

export async function findBlender(configured: string | null): Promise<string | null> {
  if (configured !== null) {
    return (await stat(configured).catch(() => null))?.isFile() === true ? configured : null;
  }
  const root = path.join(process.env['ProgramFiles'] ?? 'C:\\Program Files', 'Blender Foundation');
  const folders = (await readdir(root).catch(() => [])).filter((f) => /^Blender\b/i.test(f)).sort((a, b) => newer(versionOf(b), versionOf(a)));
  for (const folder of folders) {
    const exe = path.join(root, folder, 'blender.exe');
    if ((await stat(exe).catch(() => null))?.isFile() === true) {
      return exe;
    }
  }
  return null;
}

/** Starts Blender with a file; resolves once the process is running. */
export function openInBlender(program: string, file: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(program, [file], { detached: true, stdio: 'ignore', cwd: path.dirname(file), env: userEnvironment() });
    child.once('spawn', () => {
      child.unref();
      resolve();
    });
    child.once('error', reject);
  });
}
