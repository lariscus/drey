import { describe, expect, it } from 'vitest';
import type { HostCommand, HostNotice } from './pty-host/host-messages';
import type { HostConnection, HostLauncher, OutlivingHost } from './host-connection';
import { HOST_CRASH_EXIT_CODE, HostRequestError, HostStoppedError, PtyHostClient } from './pty-host-client';

class FakeConnection implements HostConnection {
  readonly posted: HostCommand[] = [];
  killed = false;
  private messageListener: (message: unknown) => void = () => undefined;
  private exitListener: (code: number) => void = () => undefined;

  postMessage(message: HostCommand): void {
    this.posted.push(message);
  }
  onMessage(listener: (message: unknown) => void): void {
    this.messageListener = listener;
  }
  onExit(listener: (code: number) => void): void {
    this.exitListener = listener;
  }
  kill(): void {
    this.killed = true;
  }
  readonly remembered: unknown[] = [];
  outliving: OutlivingHost | undefined;
  reply(notice: HostNotice): void {
    this.messageListener(notice);
  }
  crash(code = 1): void {
    this.exitListener(code);
  }
  /** Answers the last spawn request. */
  acceptSpawn(pid = 10): void {
    const last = [...this.posted].reverse().find((m) => m.type === 'spawn');
    if (last?.type === 'spawn') {
      this.reply({ type: 'reply', reqId: last.reqId, ok: true, value: { pid, title: 'cmd' } });
    }
  }
}

class FakeLauncher implements HostLauncher {
  readonly started: FakeConnection[] = [];
  async start(): Promise<HostConnection> {
    const connection = new FakeConnection();
    this.started.push(connection);
    return connection;
  }
}

function setup(): { client: PtyHostClient; launcher: FakeLauncher; events: string[] } {
  const launcher = new FakeLauncher();
  const events: string[] = [];
  const client = new PtyHostClient(launcher, {
    data: (id, chunk) => events.push(`data ${id} ${chunk}`),
    exit: (id, code) => events.push(`exit ${id} ${code}`),
  });
  return { client, launcher, events };
}

const request = { file: 'cmd.exe', args: [], cwd: 'C:\\', env: {}, cols: 80, rows: 24 };

/** The host starts, or is there, before it is asked. */
const started = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

async function spawn(client: PtyHostClient, launcher: FakeLauncher, sessionId: string): Promise<void> {
  const pending = client.spawn({ ...request, sessionId });
  await started();
  launcher.started.at(-1)?.acceptSpawn();
  await pending;
}

describe('PtyHostClient', () => {
  it('ends a shell that was ended while it was starting, as soon as it is there', async () => {
    const { client, launcher } = setup();
    const pending = client.spawn({ ...request, sessionId: 's1' });
    client.kill('s1');
    await started();
    const [host] = launcher.started;
    expect(host.posted.map((message) => message.type)).toEqual(['spawn']);
    host.acceptSpawn();
    await pending;
    expect(host.posted.at(-1)).toEqual({ type: 'kill', sessionId: 's1' });
  });

  it('answers a spawn with the process that started the shell, which proves the shell is its child', async () => {
    const { client, launcher } = setup();
    const pending = client.spawn({ ...request, sessionId: 's1' });
    await started();
    const [host] = launcher.started;
    Object.assign(host, { pid: 4711 });
    host.acceptSpawn();
    expect(await pending).toMatchObject({ pid: 10, hostPid: 4711 });
  });

  it('starts the host only on the first spawn', async () => {
    const { client, launcher } = setup();
    client.write('nobody', 'x');
    expect(launcher.started).toHaveLength(0);
    await spawn(client, launcher, 's1');
    await spawn(client, launcher, 's2');
    expect(launcher.started).toHaveLength(1);
    expect(client.running).toBe(true);
  });

  it('forwards commands for live sessions only and relays data and exits', async () => {
    const { client, launcher, events } = setup();
    await spawn(client, launcher, 's1');
    const host = launcher.started[0];
    client.write('s1', 'ls\r');
    client.write('ghost', 'x');
    expect(host.posted.filter((m) => m.type === 'write')).toEqual([{ type: 'write', sessionId: 's1', data: 'ls\r' }]);
    host.reply({ type: 'data', sessionId: 's1', chunk: 'out' });
    host.reply({ type: 'exit', sessionId: 's1', exitCode: 0 });
    host.reply({ type: 'data', sessionId: 's1', chunk: 'late' });
    expect(events).toEqual(['data s1 out', 'exit s1 0']);
  });

  it('loses nothing of a shell that prints and ends in the turn of the answer', async () => {
    const { client, launcher, events } = setup();
    const pending = client.spawn({ ...request, sessionId: 's1' });
    await started();
    const [host] = launcher.started;
    host.acceptSpawn();
    host.reply({ type: 'data', sessionId: 's1', chunk: 'hello' });
    host.reply({ type: 'exit', sessionId: 's1', exitCode: 0 });
    expect(await pending).toMatchObject({ pid: 10 });
    expect(events).toEqual(['data s1 hello', 'exit s1 0']);
  });

  it('tells when the last shell is over', async () => {
    const { client, launcher } = setup();
    await client.empty(60_000);
    await spawn(client, launcher, 's1');
    let over = false;
    const empty = client.empty(60_000).then(() => (over = true));
    await started();
    expect(over).toBe(false);
    launcher.started[0].reply({ type: 'exit', sessionId: 's1', exitCode: 0 });
    await empty;
  });

  it('rejects a spawn the host refuses', async () => {
    const { client, launcher } = setup();
    const pending = client.spawn({ ...request, sessionId: 's1' });
    await started();
    const host = launcher.started[0];
    const spawnMsg = host.posted[0];
    host.reply({ type: 'reply', reqId: spawnMsg.type === 'spawn' ? spawnMsg.reqId : 0, ok: false, error: 'no such file', reason: 'shell' });
    await expect(pending).rejects.toThrow('no such file');
    await expect(pending).rejects.toBeInstanceOf(HostRequestError);
    await expect(pending).rejects.toMatchObject({ reason: 'shell' });
  });

  it('ends every session on a crash, restarts once, then refuses', async () => {
    const { client, launcher, events } = setup();
    await spawn(client, launcher, 'a');
    await spawn(client, launcher, 'b');
    const pendingBusy = client.busy('a');
    launcher.started[0].crash();
    await expect(pendingBusy).rejects.toThrow(/stopped/);
    await expect(pendingBusy).rejects.toBeInstanceOf(HostStoppedError);
    expect(events).toEqual([`exit a ${HOST_CRASH_EXIT_CODE}`, `exit b ${HOST_CRASH_EXIT_CODE}`]);
    expect(client.running).toBe(false);

    await spawn(client, launcher, 'c');
    expect(launcher.started).toHaveLength(2);
    launcher.started[1].crash();

    await expect(client.spawn({ ...request, sessionId: 'd' })).rejects.toThrow(/twice/);
    await expect(client.spawn({ ...request, sessionId: 'd2' })).rejects.toBeInstanceOf(HostStoppedError);
    expect(launcher.started).toHaveLength(2);
  });

  it('a shutdown on quit is not counted as a crash', async () => {
    const { client, launcher, events } = setup();
    await spawn(client, launcher, 'a');
    client.dispose();
    const host = launcher.started[0];
    expect(host.posted.at(-1)).toEqual({ type: 'shutdown' });
    host.crash(0);
    expect(events).toEqual(['exit a 0']);
    await expect(client.spawn({ ...request, sessionId: 'b' })).rejects.toThrow(/quitting/);
  });

  it('with endTreeNow, ends the host tree at dispose itself, once (D-335)', async () => {
    const launcher = new FakeLauncher();
    const ended: number[] = [];
    const client = new PtyHostClient(launcher, { data: () => undefined, exit: () => undefined }, { endTreeNow: (pid) => ended.push(pid) });
    const pending = client.spawn({ ...request, sessionId: 'a' });
    await started();
    Object.assign(launcher.started[0], { pid: 4242 });
    launcher.started[0].acceptSpawn();
    await pending;
    client.dispose();
    client.dispose();
    expect(launcher.started[0].posted.filter((m) => m.type === 'shutdown')).toHaveLength(1);
    expect(ended).toEqual([4242]);
  });

  it('without a running host, dispose ends nothing', () => {
    const ended: number[] = [];
    const client = new PtyHostClient(new FakeLauncher(), { data: () => undefined, exit: () => undefined }, { endTreeNow: (pid) => ended.push(pid) });
    client.dispose();
    expect(ended).toEqual([]);
  });

  it('reports every started shell with the host pid', async () => {
    const launcher = new FakeLauncher();
    const shells: unknown[] = [];
    const client = new PtyHostClient(launcher, { data: () => undefined, exit: () => undefined }, { onSpawned: (shell) => shells.push(shell) });
    const pending = client.spawn({ ...request, sessionId: 'a' });
    await started();
    Object.assign(launcher.started[0], { pid: 77 });
    launcher.started[0].acceptSpawn(1234);
    await pending;
    expect(shells).toEqual([{ sessionId: 'a', pid: 1234, hostPid: 77, file: 'cmd.exe', requestedAt: expect.any(Number), hostStartedAt: expect.any(Number) }]);
  });

  it('tells of a shell\'s exit the host reported, never of a host crash (its shells may outlive it, D-334)', async () => {
    const launcher = new FakeLauncher();
    const exited: string[] = [];
    const client = new PtyHostClient(launcher, { data: () => undefined, exit: () => undefined }, { onShellExited: (id) => exited.push(id) });
    await spawn(client, launcher, 'a');
    await spawn(client, launcher, 'b');
    launcher.started[0].reply({ type: 'exit', sessionId: 'a', exitCode: 0 });
    launcher.started[0].crash();
    expect(exited).toEqual(['a']);
  });

  it('hands over the shells a crashed host held, not one that had ended, and none at a quit', async () => {
    const launcher = new FakeLauncher();
    const lost: number[][] = [];
    const client = new PtyHostClient(launcher, { data: () => undefined, exit: () => undefined }, { onShellsLost: (shells) => lost.push(shells.map((shell) => shell.pid)) });
    for (const [index, id] of ['a', 'b', 'c'].entries()) {
      const pending = client.spawn({ ...request, sessionId: id });
      await started();
      launcher.started[0].acceptSpawn(100 + index);
      await pending;
    }
    launcher.started[0].reply({ type: 'exit', sessionId: 'b', exitCode: 0 });
    launcher.started[0].crash();
    expect(lost).toEqual([[100, 102]]);
    client.dispose();
    expect(lost).toHaveLength(1);
  });

  it('takes back what a host that outlives Drey runs, and lets it go on at the quit', async () => {
    const host = new FakeConnection();
    const remember = (state: unknown): void => void host.remembered.push(state);
    const ran = { file: 'pwsh', folder: 'C:/v', requestedAt: 1, replay: 'so far' };
    host.outliving = { startedAt: 5, found: { sessions: [{ ...ran, sessionId: 'on', pid: 70 }, { ...ran, sessionId: 'over', pid: 71, exitCode: 2 }], states: ['places'] }, remember };
    const heard: string[] = [];
    const launcher = { start: () => Promise.reject(new Error('there is one')), find: async () => host };
    const client = new PtyHostClient(launcher, { data: (id, chunk) => heard.push(`data ${id} ${chunk}`), exit: (id, code) => heard.push(`exit ${id} ${code}`) }, { onFound: ({ states }) => heard.push(`found ${states.join()}`), onSpawned: ({ pid }) => heard.push(`shell ${pid}`) });
    await client.takeBack();
    host.reply({ type: 'data', sessionId: 'on', chunk: 'more' });
    host.reply({ type: 'data', sessionId: 'over', chunk: 'x' });
    client.write('on', 'ls');
    client.remember('now');
    client.dispose();
    expect(heard).toEqual(['shell 70', 'found places', 'data on more']);
    expect(host.posted).toEqual([{ type: 'write', sessionId: 'on', data: 'ls' }]);
    expect(host.remembered).toEqual(['now']);
    expect(host.killed).toBe(true);
  });

  it('counts an ordered end of such a host as no crash: its terminals are over, none is lost', async () => {
    const launcher = new FakeLauncher();
    const lost: unknown[] = [];
    const exited: string[] = [];
    const client = new PtyHostClient(launcher, { data: () => undefined, exit: (id, code) => exited.push(`${id} ${code}`) }, { onShellsLost: (shells) => lost.push(shells) });
    for (const id of ['a', 'b', 'c']) {
      await spawn(client, launcher, id);
      launcher.started.at(-1)!.crash(0);
    }
    expect(exited).toEqual(['a 0', 'b 0', 'c 0']);
    expect(lost).toEqual([]);
  });
});
