import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { HostLink } from './host-link';
import { readHostRecord, writeHostRecord, type HostRecord } from './host-record';
import { TerminalPart, type TerminalPartDeps } from './terminal-part';
import type { ToHost } from './wire';

/** The host as the part sees it. */
class Link {
  readonly sent: ToHost['type'][] = [];
  private closed: (ordered: boolean) => void = () => undefined;
  private tell: (message: { readonly type?: unknown }) => void = () => undefined;

  send = ({ type }: ToHost): void => {
    this.sent.push(type);
    if (type === 'farewell') {
      this.tell({ type: 'leaving' });
    } else if (type === 'shutdown') {
      this.closed(true);
    }
  };
  onMessage = (listener: typeof this.tell): void => void (this.tell = listener);
  onClose = (listener: typeof this.closed): void => void (this.closed = listener);
  close = (): void => undefined;
  runs(...sessionIds: string[]): void {
    this.tell({ type: 'running', terminals: sessionIds.map((sessionId) => ({ sessionId, folder: 'C:/v' })) } as never);
  }
}

describe('the terminal part of Drey Service', () => {
  let folder: string;
  let link: Link;
  let record: HostRecord;
  let ended: number[];

  beforeEach(() => {
    folder = mkdtempSync(path.join(os.tmpdir(), 'drey-terminal-part-'));
    link = new Link();
    record = { pid: process.pid, address: path.join(folder, 'socket', 'pipe'), key: 'k', files: [] };
    ended = [];
  });

  afterEach(() => rmSync(folder, { recursive: true, force: true }));

  const partOver = (over: Partial<TerminalPartDeps> = {}): TerminalPart =>
    new TerminalPart({ dataFolder: folder, log: () => undefined, changed: () => undefined, keepFiles: async () => true } as never, {
      start: () => Promise.reject(new Error('there is one')),
      meet: async () => link as unknown as HostLink,
      endTree: async (pid) => void ended.push(pid),
      replaceable: true,
      words: (key) => key,
      ...over,
    });

  it('waits at a handover for a host that only just starts: the next service has to find it', async () => {
    let up: () => void = () => undefined;
    const part = partOver({
      start: async () => {
        await new Promise<void>((resolve) => (up = resolve));
        await writeHostRecord(folder, record);
        return { record, link: link as unknown as HostLink };
      },
    });
    void part.control('terminals', 'start');
    let over = false;
    const handover = part.handOver().then(() => (over = true));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(over).toBe(false);
    up();
    await handover;
    const next = partOver();
    await next.meet();
    expect(next.components()['terminals']).toMatchObject({ state: 'running' });
  });

  it('asks a host that did not answer again, and forgets one whose process is gone', async () => {
    await writeHostRecord(folder, record);
    let answers = false;
    const part = partOver({ meet: async () => (answers ? (link as unknown as HostLink) : null) });
    await part.meet();
    expect(await readHostRecord(folder)).toEqual(record);
    answers = true;
    await part.tick();
    expect(part.components()['terminals']).toMatchObject({ state: 'running' });
    await writeHostRecord(folder, { ...record, pid: 2 ** 30 });
    await partOver({ meet: async () => null }).meet();
    expect(await readHostRecord(folder)).toBeNull();
  });

  it('ends the processes from outside only where a terminal still runs', async () => {
    await writeHostRecord(folder, record);
    const idle = partOver();
    await idle.meet();
    await idle.endWork();
    expect([link.sent, ended]).toEqual([['shutdown'], []]);
    await writeHostRecord(folder, record);
    const busy = partOver();
    await busy.meet();
    link.runs('s1');
    await busy.endWork();
    expect([link.sent, ended]).toEqual([['shutdown', 'farewell', 'shutdown'], [process.pid]]);
  });
});
