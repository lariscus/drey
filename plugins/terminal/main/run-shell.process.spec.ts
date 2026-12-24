import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { describe, expect, it } from 'vitest';
import { runShellOf } from './run-shell';
import { killProcessTree, runBounded } from './tree-kill';

const windows = process.platform === 'win32';

/** Runs the command as a command run would, outside a PTY, and resolves to its exit code and output. */
async function runOf(command: string): Promise<{ code: number | null; out: string }> {
  const shell = runShellOf(command, [], process.platform, process.env['SHELL']);
  const child = spawn(shell.file, [...shell.args], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  let out = '';
  child.stdout.on('data', (chunk: Buffer) => (out += chunk.toString()));
  const [code] = (await once(child, 'exit')) as [number | null];
  return { code, out };
}

describe.runIf(windows)('a command run in Windows PowerShell (req-988)', () => {
  it('runs the command as written, quotes and all', async () => {
    const { code, out } = await runOf('Write-Output "a ; b" \'c\'');
    expect(code).toBe(0);
    expect(out).toContain('a ; b');
    expect(out).toContain('c');
  });

  it('ends with a native program\'s exit code, and 1 for a failed cmdlet', async () => {
    expect((await runOf('cmd /c exit 3')).code).toBe(3);
    expect((await runOf('Get-Item C:\\no-such-file-here-1234')).code).toBe(1);
  });
});

describe('killProcessTree', () => {
  it('waits for a helper that hangs only so long', async () => {
    expect(await runBounded(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], 500)).toEqual({ code: null, detail: 'no answer after 500 ms' });
    expect(await runBounded(process.execPath, ['-e', 'process.stderr.write("denied"); process.exit(1)'], 30_000)).toEqual({ code: 1, detail: 'denied' });
  });

  it('ends a process and the process it started', async () => {
    // The child starts a grandchild that shares its stdout: the pipe closes only when both are gone.
    const script = "const { spawn } = require('node:child_process'); spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'inherit' }); setInterval(() => {}, 1000); process.stdout.write('up\\n');";
    const child = spawn(process.execPath, ['-e', script], { stdio: ['ignore', 'pipe', 'ignore'], detached: !windows, windowsHide: true });
    await once(child.stdout, 'data');
    const closed = once(child.stdout, 'close');
    await killProcessTree(child.pid!);
    await closed;
    expect(child.stdout.readableEnded || child.stdout.destroyed).toBe(true);
  });
});
