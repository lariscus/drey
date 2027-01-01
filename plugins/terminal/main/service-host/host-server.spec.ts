import { randomUUID } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PtyProcess, PtySpawner } from '../pty-host/pty-port';
import { meetHost, type HostLink } from './host-link';
import type { HostRecord } from './host-record';
import { HostServer } from './host-server';

/** A shell the spec drives by hand. */
class Shell implements PtyProcess {
  readonly typed: string[] = [];
  print: (data: string) => void = () => undefined;
  private over: (event: { exitCode: number }) => void = () => undefined;

  constructor(readonly pid: number) {}

  onData = (listener: (data: string) => void): void => void (this.print = listener);
  onExit = (listener: (event: { exitCode: number }) => void): void => void (this.over = listener);
  write = (data: string): void => void this.typed.push(data);
  resize = (): void => undefined;
  pause = vi.fn();
  resume = vi.fn();
  kill = (): void => this.exit(1);
  exit(exitCode: number): void {
    this.over({ exitCode });
  }
}

type Heard = { readonly type?: unknown; readonly [key: string]: unknown };

describe('the terminal host of Drey Service', () => {
  let shells: Shell[];
  let record: HostRecord;
  let links: HostLink[];
  const exit = vi.fn();

  async function serve(lookMs = 60_000): Promise<void> {
    shells = [];
    links = [];
    exit.mockClear();
    const name = `drey-terminal-spec-${randomUUID()}`;
    record = { pid: 1, address: process.platform === 'win32' ? `\\\\.\\pipe\\${name}` : path.join(os.tmpdir(), name), key: 'right', files: [] };
    const spawner: PtySpawner = { spawn: () => (shells.push(new Shell(100 + shells.length)), shells.at(-1)!), busy: async () => true } as unknown as PtySpawner;
    await new HostServer({ ...record, spawner, exit, lookMs }).listen();
  }

  beforeEach(() => serve());

  afterEach(() => links.forEach((link) => link.close()));

  async function connect(who: Parameters<typeof meetHost>[1], key = 'right'): Promise<{ link: HostLink; heard: Heard[] } | null> {
    const link = await meetHost({ ...record, key }, who);
    if (link === null) {
      return null;
    }
    links.push(link);
    const heard: Heard[] = [];
    link.onMessage((message) => heard.push(message as Heard));
    return { link, heard };
  }

  const drey = async (owner: string) => (await connect({ role: 'drey', owner }))!;
  const spawn = (link: HostLink, sessionId: string): void => link.send({ type: 'spawn', reqId: 7, sessionId, file: 'pwsh', args: [], cwd: 'C:/v', env: {}, cols: 80, rows: 24 });

  it('runs a terminal on without its Drey, and gives the next one of the same data folder its output and its place', async () => {
    const service = (await connect({ role: 'service' }))!;
    const first = await drey('mine');
    spawn(first.link, 's1');
    await vi.waitFor(() => expect(first.heard).toContainEqual({ type: 'reply', reqId: 7, ok: true, value: { pid: 100, title: expect.any(String) } }));
    first.link.send({ type: 'state', state: ['place'] });
    shells[0].print('before ');
    await vi.waitFor(() => expect(first.heard).toContainEqual({ type: 'data', sessionId: 's1', chunk: 'before ' }));
    const gone = new Promise<boolean>((resolve) => first.link.onClose(resolve));
    first.link.close();
    expect(await gone).toBe(false);
    shells[0].print('x'.repeat(200_000));
    shells[0].print(' after');
    expect(service.heard.at(-1)).toEqual({ type: 'running', terminals: [{ sessionId: 's1', folder: 'C:/v' }] });

    expect((await drey('other')).link.greeting).toMatchObject({ sessions: [], states: [] });
    const { link, heard } = await drey('mine');
    const { greeting } = link;
    expect(greeting).toMatchObject({ sessions: [{ sessionId: 's1', pid: 100, folder: 'C:/v' }], states: [['place']] });
    // The last output may still be on its way in a batch: then it follows as output.
    await vi.waitFor(() => expect([greeting.sessions[0].replay, ...heard.map(({ chunk }) => chunk)].join('')).toMatch(/^before x{200000} after$/));
    // Nobody acknowledged that output: a program must not stand still because no window looks.
    expect(shells[0].pause.mock.calls).toHaveLength(shells[0].resume.mock.calls.length);
    link.send({ type: 'write', sessionId: 's1', data: 'ls' });
    await vi.waitFor(() => expect(shells[0].typed).toEqual(['ls']));
  });

  it('lets nobody in without the key, and no Drey at the terminals of another', async () => {
    expect(await connect({ role: 'drey', owner: 'mine' }, 'wrong')).toBeNull();
    const mine = await drey('mine');
    const other = await drey('other');
    spawn(mine.link, 's1');
    await vi.waitFor(() => expect(mine.heard).toHaveLength(1));
    other.link.send({ type: 'write', sessionId: 's1', data: 'format' });
    other.link.send({ type: 'kill', sessionId: 's1' });
    other.link.send({ type: 'shutdown' });
    other.link.send({ type: 'busy', reqId: 1, sessionId: 's1' });
    await vi.waitFor(() => expect(other.heard).toEqual([{ type: 'reply', reqId: 1, ok: true, value: { busy: false } }]));
    expect(shells[0].typed).toEqual([]);
    expect(exit).not.toHaveBeenCalled();
  });

  it('ends its shells on the word of the service, tells that it was ordered, and ends itself when nothing is left', async () => {
    const service = (await connect({ role: 'service' }))!;
    const mine = await drey('mine');
    spawn(mine.link, 's1');
    await vi.waitFor(() => expect(mine.heard).toHaveLength(1));
    const ordered = new Promise<boolean>((resolve) => mine.link.onClose(resolve));
    service.link.send({ type: 'shutdown' });
    expect(await ordered).toBe(true);
    expect(mine.heard).toContainEqual({ type: 'exit', sessionId: 's1', exitCode: 1 });
    await vi.waitFor(() => expect(exit).toHaveBeenCalledOnce());
  });

  it('ends itself once no Drey is there and the last shell is over', async () => {
    const mine = await drey('mine');
    spawn(mine.link, 's1');
    await vi.waitFor(() => expect(mine.heard).toHaveLength(1));
    shells[0].exit(0);
    await vi.waitFor(() => expect(mine.heard).toHaveLength(2));
    expect(exit).not.toHaveBeenCalled();
    mine.link.close();
    await vi.waitFor(() => expect(exit).toHaveBeenCalledOnce());
  });

  it('ends its shells when no Drey and no service comes any more: nothing would show them', async () => {
    await serve(100);
    const { link, heard } = await drey('mine');
    spawn(link, 's1');
    await vi.waitFor(() => expect(heard).toHaveLength(1));
    await new Promise((resolve) => setTimeout(resolve, 300)); // more looks than an unused host gets
    expect(exit).not.toHaveBeenCalled();
    const killed = vi.spyOn(shells[0], 'kill');
    link.close();
    await vi.waitFor(() => expect(exit).toHaveBeenCalled(), 10_000);
    expect(killed).toHaveBeenCalled();
  });

  it('keeps what ended and how the tabs stood until the next Drey has put it up, for each of two Dreys', async () => {
    const [one, two] = [await drey('mine'), await drey('mine')];
    spawn(one.link, 's1');
    spawn(two.link, 's2');
    await vi.waitFor(() => expect([one.heard, two.heard].map(({ length }) => length)).toEqual([1, 1]));
    one.link.send({ type: 'state', state: ['one'] });
    two.link.send({ type: 'state', state: ['two'] });
    one.link.send({ type: 'busy', reqId: 8, sessionId: 's1' });
    two.link.send({ type: 'busy', reqId: 8, sessionId: 's2' });
    await vi.waitFor(() => expect([one.heard, two.heard].map(({ length }) => length)).toEqual([2, 2]));
    const gone = Promise.all([one, two].map(({ link }) => new Promise((resolve) => link.onClose(resolve))));
    one.link.close();
    two.link.close();
    await gone;
    shells[0].exit(3);
    const all = { sessions: [{ sessionId: 's1', exitCode: 3 }, { sessionId: 's2' }], states: [['one'], ['two']] };
    const broken = await drey('mine'); // gone before it put anything up
    expect(broken.link.greeting).toMatchObject(all);
    const over = new Promise((resolve) => broken.link.onClose(resolve));
    broken.link.close();
    await over;
    const next = await drey('mine');
    expect(next.link.greeting).toMatchObject(all);
    next.link.send({ type: 'state', state: ['now'] });
    next.link.close();
    await vi.waitFor(async () => expect((await drey('mine')).link.greeting).toMatchObject({ sessions: [{ sessionId: 's2' }], states: [['now']] }));
  });

  it('ends itself when the Drey it was started for never came', async () => {
    await serve(1);
    await connect({ role: 'service' });
    await vi.waitFor(() => expect(exit).toHaveBeenCalled());
  });
});
