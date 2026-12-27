import { describe, expect, it } from 'vitest';
import { builtinProfiles } from './profiles/builtin-source';
import { SessionRegistry } from './session-registry';
import { HostRequestError, HostStoppedError } from './pty-host-client';
import type { StartFolderFs } from './start-folder';
import { TerminalService, type TerminalHost } from './terminal-service';
import type { ResolvedProfile } from './profiles/resolved-profile';

class RecordingHost implements TerminalHost {
  readonly calls: string[] = [];
  spawnRequests: Array<Parameters<TerminalHost['spawn']>[0]> = [];
  failSpawn = false;
  failWith: Error | null = null;
  async spawn(request: Parameters<TerminalHost['spawn']>[0]): Promise<{ pid: number; title: string }> {
    this.spawnRequests.push(request);
    if (this.failWith !== null) {
      throw this.failWith;
    }
    if (this.failSpawn) {
      throw new Error('boom');
    }
    return { pid: 99, title: 'cmd' };
  }
  async busy(): Promise<boolean> {
    return true;
  }
  write(id: string, data: string): void {
    this.calls.push(`write ${id} ${data}`);
  }
  resize(id: string, cols: number, rows: number): void {
    this.calls.push(`resize ${id} ${cols}x${rows}`);
  }
  ack(id: string, bytes: number): void {
    this.calls.push(`ack ${id} ${bytes}`);
  }
  kill(id: string): void {
    this.calls.push(`kill ${id}`);
  }
}

/** Absolute folders of this system: the open vault and one outside it. */
const [VAULT, ELSEWHERE] = process.platform === 'win32' ? ['C:\\Vault', 'D:\\Elsewhere'] : ['/vault', '/elsewhere'];

const allowAll: StartFolderFs = { realpath: async (p) => p, isDirectory: async () => true };

/** The built-ins as the catalog hands them out, Windows PowerShell the default. */
const BUILTINS: readonly ResolvedProfile[] = builtinProfiles({ SystemRoot: 'C:\\Windows' }, 'win32').map((found, index) => ({
  profile: { id: found.id, name: found.name, kind: found.kind, detected: false, source: found.source, hidden: false, isDefault: index === 0, program: found.file, args: found.args },
  file: found.file,
  args: found.args,
}));

function setup(extra: readonly ResolvedProfile[] = [], fs: StartFolderFs = allowAll): { service: TerminalService; host: RecordingHost; registry: SessionRegistry; emitted: unknown[] } {
  const host = new RecordingHost();
  const registry = new SessionRegistry();
  const emitted: unknown[] = [];
  let n = 0;
  const service = new TerminalService({
    host,
    registry,
    profiles: async () => [...BUILTINS, ...extra],
    roots: async () => [VAULT],
    environment: () => ({ Path: 'C:\\Windows' }),
    emit: (windowId, event, data) => emitted.push({ windowId, event, data }),
    newSessionId: () => `s${++n}`,
    end: async (id) => host.kill(id),
    fs,
  });
  return { service, host, registry, emitted };
}

const spawnPayload = { profileId: 'cmd', cwd: VAULT, cols: 80, rows: 24 };

describe('TerminalService', () => {
  it('lists profiles without what they run', async () => {
    const { service } = setup();
    expect(await service.profiles()).toEqual([
      expect.objectContaining({ id: 'windows-powershell', name: 'Windows PowerShell', kind: 'powershell', source: 'builtin', hidden: false, isDefault: true }),
      expect.objectContaining({ id: 'cmd', name: 'Command Prompt', kind: 'cmd', source: 'builtin', hidden: false, isDefault: false }),
    ]);
  });

  it('starts an own profile in its own folder with its variables (req-601c)', async () => {
    const own: ResolvedProfile = {
      profile: { id: 'own:dev', name: 'Dev', kind: 'custom', detected: false, source: 'own', hidden: false, isDefault: false, program: 'dev.exe', args: [] },
      file: 'C:\\Tools\\dev.exe',
      args: ['-x'],
      env: { NODE_ENV: 'development' },
      cwd: ELSEWHERE,
    };
    const { service, host } = setup([own]);
    await service.spawn({ ...spawnPayload, profileId: 'own:dev' }, 1);
    expect(host.spawnRequests[0]).toMatchObject({ cwd: ELSEWHERE, env: { Path: 'C:\\Windows', NODE_ENV: 'development' }, args: ['-x'] });
    // A folder the owner chose in Files goes before the profile's own.
    await service.spawn({ ...spawnPayload, profileId: 'own:dev', here: true }, 1);
    expect(host.spawnRequests[1]).toMatchObject({ cwd: VAULT });
  });

  it('spawns the profile in the checked folder with the scrubbed environment', async () => {
    const { service, host } = setup();
    await expect(service.spawn(spawnPayload, 1)).resolves.toEqual({ sessionId: 's1', title: 'cmd', pid: 99, cwd: VAULT });
    expect(host.spawnRequests[0]).toMatchObject({ sessionId: 's1', cwd: VAULT, env: { Path: 'C:\\Windows' }, args: [] });
    expect(host.spawnRequests[0].file).toMatch(/cmd\.exe$/i);
  });

  it('refuses an unknown profile and a folder outside the roots, naming the reason (D-181)', async () => {
    const { service, host } = setup();
    await expect(service.spawn({ ...spawnPayload, profileId: 'bash -c rm' }, 1)).resolves.toEqual({ failed: 'shell', detail: expect.stringMatching(/unknown profile/) });
    await expect(service.spawn({ ...spawnPayload, cwd: ELSEWHERE }, 1)).resolves.toEqual({ failed: 'folder_outside', detail: expect.stringMatching(/inside an open folder/) });
    expect(host.spawnRequests).toHaveLength(0);
  });

  it('names a start folder that no longer exists (D-181)', async () => {
    const missing: StartFolderFs = { realpath: () => Promise.reject(new Error('ENOENT')), isDirectory: async () => false };
    const { service } = setup([], missing);
    await expect(service.spawn(spawnPayload, 1)).resolves.toMatchObject({ failed: 'folder_missing' });
  });

  it("names the host's reasons: no node-pty, no shell, a stopped host (D-181)", async () => {
    const { service, host, registry } = setup();
    host.failWith = new HostRequestError('node-pty could not be loaded: x', 'module');
    await expect(service.spawn(spawnPayload, 1)).resolves.toMatchObject({ failed: 'module' });
    host.failWith = new HostRequestError('File not found: C:\\pwsh.exe', 'shell');
    await expect(service.spawn(spawnPayload, 1)).resolves.toMatchObject({ failed: 'shell' });
    host.failWith = new HostStoppedError('The terminal host stopped');
    await expect(service.spawn(spawnPayload, 1)).resolves.toMatchObject({ failed: 'host', detail: 'The terminal host stopped' });
    expect(registry.size).toBe(0);
  });

  it('forgets a session the host could not start', async () => {
    const { service, host, registry } = setup();
    host.failSpawn = true;
    await expect(service.spawn(spawnPayload, 1)).rejects.toThrow('boom');
    expect(registry.size).toBe(0);
  });

  it('lets only the starting window drive a session', async () => {
    const { service, host, registry } = setup();
    await service.spawn(spawnPayload, 1);
    service.write({ sessionId: 's1', data: 'x' }, 1);
    service.resize({ sessionId: 's1', cols: 100, rows: 30 }, 1);
    service.ack({ sessionId: 's1', bytes: 10 }, 1);
    await expect(service.busy({ sessionId: 's1' }, 1)).resolves.toEqual({ busy: true });
    expect(() => service.write({ sessionId: 's1', data: 'y' }, 2)).toThrow(/another window/);
    await expect(service.kill({ sessionId: 's1' }, 2)).rejects.toThrow(/another window/);
    expect(registry.pidOf('s1')).toBe(99);
    expect(host.calls).toEqual(['write s1 x', 'resize s1 100x30', 'ack s1 10']);
  });

  it('lets a late call for an ended session pass quietly', async () => {
    const { service, host } = setup();
    await service.spawn(spawnPayload, 1);
    service.hostExit('s1', 0);
    service.ack({ sessionId: 's1', bytes: 5 }, 1);
    service.write({ sessionId: 's1', data: 'x' }, 2);
    await service.kill({ sessionId: 'never' }, 1);
    await expect(service.busy({ sessionId: 's1' }, 1)).resolves.toEqual({ busy: false });
    expect(host.calls).toEqual([]);
  });

  it('numbers data frames per session', async () => {
    const { service, host, emitted } = setup();
    await service.spawn(spawnPayload, 1);
    await service.spawn(spawnPayload, 2);
    service.hostData('s1', 'a');
    service.hostData('s1', 'b');
    service.hostData('s2', 'c');
    service.hostExit('s1', 0);
    service.hostData('s1', 'late');
    expect(emitted).toEqual([
      { windowId: 1, event: 'data', data: { sessionId: 's1', chunk: 'a', seq: 1 } },
      { windowId: 1, event: 'data', data: { sessionId: 's1', chunk: 'b', seq: 2 } },
      { windowId: 2, event: 'data', data: { sessionId: 's2', chunk: 'c', seq: 1 } },
      { windowId: 1, event: 'exit', data: { sessionId: 's1', exitCode: 0 } },
    ]);
    expect(host.calls).toEqual([]);
  });

  it('starts no shell for a page that went while its folder was looked up', async () => {
    let found: () => void = () => undefined;
    const slow: StartFolderFs = { realpath: async (p) => p, isDirectory: () => new Promise((resolve) => (found = () => resolve(true))) };
    const { service, host, registry } = setup([], slow);
    const answer = service.spawn(spawnPayload, 1);
    await new Promise((resolve) => setTimeout(resolve));
    registry.leave(1);
    found();
    await expect(answer).rejects.toThrow(/is gone/);
    expect(host.spawnRequests).toEqual([]);
    // The window's next page starts its own.
    found = () => undefined;
    const next = service.spawn(spawnPayload, 1);
    await new Promise((resolve) => setTimeout(resolve));
    found();
    await expect(next).resolves.toMatchObject({ sessionId: 's1' });
  });
});
