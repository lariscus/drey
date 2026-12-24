import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ResolvedProfile } from './profiles/resolved-profile';
import { SessionRegistry } from './session-registry';
import type { StartFolderFs } from './start-folder';
import { TerminalService, type TerminalHost } from './terminal-service';
import { GIVE_UP_MS } from './typed-commands';

/** A prepared command, through the service: what reaches the shell, when, and what never does. */

const [VAULT, ELSEWHERE] = process.platform === 'win32' ? ['C:\\Vault', 'D:\\Elsewhere'] : ['/vault', '/elsewhere'];
const CMD = 'git status';

const profile = (id: string, file: string, isDefault: boolean, more: Partial<ResolvedProfile> = {}): ResolvedProfile =>
  ({ profile: { id, name: id, source: 'builtin', isDefault }, file, args: [], ...more }) as unknown as ResolvedProfile;

function setup(profiles: readonly ResolvedProfile[] = [profile('cmd', 'cmd.exe', true)], fs: StartFolderFs = { realpath: async (p) => p, isDirectory: async () => true }) {
  const written: string[] = [];
  const spawned: Parameters<TerminalHost['spawn']>[0][] = [];
  const host = {
    spawn: async (request: Parameters<TerminalHost['spawn']>[0]) => {
      spawned.push(request);
      return { pid: 9, title: 'cmd' };
    },
    write: (_id: string, data: string) => void written.push(data),
  } as unknown as TerminalHost;
  let n = 0;
  const service = new TerminalService({
    host,
    registry: new SessionRegistry(),
    profiles: async () => profiles,
    roots: async () => [VAULT],
    environment: () => ({}),
    emit: () => undefined,
    newSessionId: () => `s${++n}`,
    end: async () => undefined,
    fs,
  });
  const open = (typed = CMD, cwd = VAULT) => service.spawn({ profileId: 'cmd', cwd, cols: 80, rows: 24, typed }, 1);
  /** What the shell prints once it is ready, from the environment it was started with. */
  const signal = (): string => `\x1b${/\$E(\]7337;[^$]+)/.exec(spawned.at(-1)!.env['PROMPT']!)![1]}\x1b\\`;
  return { service, written, spawned, open, signal };
}

describe('a command to type', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('is written once, as it is and without Enter, when the shell says it is ready', async () => {
    const { service, written, open, signal } = setup();
    await open();
    service.hostData('s1', 'Welcome\r\nC:\\Vault>');
    expect(written).toEqual([]);
    const mark = signal();
    service.hostData('s1', mark.slice(0, 7));
    service.hostData('s1', mark.slice(7));
    service.hostData('s1', mark);
    await expect(service.typed({ sessionId: 's1' }, 1)).resolves.toBeNull();
    expect(written).toEqual([CMD]);
  });

  it("stays out when the owner typed first; the terminal's own answers do not count", async () => {
    const { service, written, open, signal } = setup();
    await open();
    service.write({ sessionId: 's1', data: '\x1b[1;1R' }, 1);
    service.write({ sessionId: 's1', data: 'python\r' }, 1);
    service.hostData('s1', signal());
    await expect(service.typed({ sessionId: 's1' }, 1)).resolves.toBe('typed_first');
    expect(written).toEqual(['\x1b[1;1R', 'python\r']);
  });

  it('is given up when no signal comes, and not typed later', async () => {
    const { service, written, open, signal } = setup();
    await open();
    const outcome = service.typed({ sessionId: 's1' }, 1);
    vi.advanceTimersByTime(GIVE_UP_MS);
    await expect(outcome).resolves.toBe('not_ready');
    service.hostData('s1', signal());
    expect(written).toEqual([]);
  });

  it('says that the shell ended first', async () => {
    const { service, open } = setup();
    await open();
    service.hostExit('s1', 1);
    await expect(service.typed({ sessionId: 's1' }, 1)).resolves.toBe('ended');
  });

  it("belongs to its folder, not to the profile's, and to the window that asked", async () => {
    const { service, spawned, open } = setup([profile('cmd', 'cmd.exe', true, { cwd: ELSEWHERE })]);
    await open();
    expect(spawned[0]!.cwd).toBe(VAULT);
    await expect(service.typed({ sessionId: 's1' }, 2)).rejects.toThrow(/another window/);
    await expect(open(CMD, ELSEWHERE)).resolves.toMatchObject({ failed: 'folder_outside' });
  });

  it.each(['a\rb', 'a\n', 'a\u2028b', 'a\tb', 'a\u202eb', ' '])('starts no shell for %j, even past the check', async (typed) => {
    const { open, spawned } = setup();
    await expect(open(typed)).rejects.toThrow(/cannot be typed/);
    expect(spawned).toEqual([]);
  });

  it('is judged before anything opens', async () => {
    const missing: StartFolderFs = { realpath: () => Promise.reject(new Error('ENOENT')), isDirectory: async () => false };
    const ask = (service: TerminalService, command = CMD, cwd = VAULT) => service.checkTyped({ command, cwd });
    await expect(ask(setup().service)).resolves.toEqual({ profileId: 'cmd', profileName: 'cmd' });
    await expect(ask(setup().service, 'a\nb')).resolves.toEqual({ refused: 'lines' });
    await expect(ask(setup().service, CMD, ELSEWHERE)).resolves.toEqual({ refused: 'folder_outside' });
    await expect(ask(setup().service, CMD, 'notes')).resolves.toEqual({ refused: 'folder_outside' });
    await expect(ask(setup(undefined, missing).service)).resolves.toEqual({ refused: 'folder_missing' });
    await expect(ask(setup([]).service)).resolves.toEqual({ refused: 'shell' });
    await expect(ask(setup([profile('py', 'python.exe', true)]).service)).resolves.toEqual({ refused: 'unready_shell' });
  });
});
