import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { describe, expect, it, vi } from 'vitest';
import { WorkspaceGit } from './workspace-git';

const calls = vi.hoisted(() => [] as { program: string; env: NodeJS.ProcessEnv }[]);

vi.mock('node:child_process', async (original) => ({
  ...(await original<typeof import('node:child_process')>()),
  spawn: (program: string, _args: readonly string[], options: { env: NodeJS.ProcessEnv }) => {
    calls.push({ program, env: options.env });
    const child = Object.assign(new EventEmitter(), { stderr: new PassThrough(), pid: 1, exitCode: null, signalCode: null });
    queueMicrotask(() => child.emit('close', 0));
    return child;
  },
  execFile: (program: string, _args: readonly string[], options: { env: NodeJS.ProcessEnv }, done: (error: null, stdout: string) => void) => {
    calls.push({ program, env: options.env });
    done(null, '');
  },
}));

describe('WorkspaceGit', () => {
  it('starts git untranslated and without a prompt, since it reads what git says', async () => {
    const git = new WorkspaceGit(async () => 'git');
    await (await git.clone('url', 'folder', () => undefined)).done;
    await git.branches('folder');
    expect(calls).toHaveLength(2);
    for (const call of calls) {
      expect(call.env).toMatchObject({ GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C' });
    }
  });
});
