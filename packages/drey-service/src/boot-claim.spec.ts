import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtempSync, promises as fsp, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BOOT_CLAIM_FILE, bootUnderway, claimBoot, releaseBoot, whyNotStart, type ClaimProbe } from './boot-claim';
import { SERVICE_LOCK_VERSION, writeServiceLock, type ServiceLock } from './service-lock';

/** One service starts per home; a marker a crashed start left behind never keeps the next one out. */

const WRITTEN = Date.parse('2026-12-21T08:00:00Z');
let home: string;

beforeEach(() => (home = mkdtempSync(path.join(tmpdir(), 'drey-claim-'))));
afterEach(() => rmSync(home, { recursive: true, force: true }));

function marker(text: string, writtenMs = WRITTEN): void {
  const file = path.join(home, BOOT_CLAIM_FILE);
  writeFileSync(file, text, 'utf8');
  utimesSync(file, new Date(writtenMs), new Date(writtenMs));
}
const machine = (pid: number, bornMs: number | null): ClaimProbe => ({ alive: (asked) => asked === pid, startMs: async () => bornMs });
const holder = (): Promise<string> => fsp.readFile(path.join(home, BOOT_CLAIM_FILE), 'utf8');

describe('bootUnderway', () => {
  it('says whether another process starts a service in the home now', async () => {
    expect(await bootUnderway(home, machine(0, null))).toBe(false);
    marker('4242');
    expect(await bootUnderway(home, machine(4242, WRITTEN - 2_000))).toBe(true);
    expect(await bootUnderway(home, machine(4242, WRITTEN + 3_600_000))).toBe(false);
    expect(await bootUnderway(home, machine(1, null))).toBe(false);
  });
});

describe('a clock that jumped while a service starts (Linux)', () => {
  const mark = (pid: number, ticks = 987) => ({ pid, boot: 'b1', ticks });
  const lateBorn = (ticks: number): ClaimProbe => ({ alive: () => true, startMs: async () => WRITTEN + 3_600_000, mark: async (pid) => mark(pid, ticks) });
  const leave = (of: object): void => writeFileSync(path.join(home, `${BOOT_CLAIM_FILE}.mark`), JSON.stringify(of), 'utf8');

  it('the starting one is told by its mark, not by a birth that seems too late', async () => {
    marker('4242');
    leave(mark(4242));
    expect(await bootUnderway(home, lateBorn(987))).toBe(true);
    expect(await claimBoot(home, lateBorn(987))).toBe(false);
    expect(await bootUnderway(home, lateBorn(5))).toBe(false);
  });

  it('a claim without a mark, or with that of another number, is judged by the birth as before', async () => {
    marker('4242');
    expect(await bootUnderway(home, lateBorn(987))).toBe(false);
    leave(mark(7));
    expect(await bootUnderway(home, lateBorn(987))).toBe(false);
  });

  it('a claim leaves its mark beside the bare number, and takes both away', async () => {
    expect(await claimBoot(home, lateBorn(987))).toBe(true);
    expect(await holder()).toBe(String(process.pid));
    expect(JSON.parse(await fsp.readFile(path.join(home, `${BOOT_CLAIM_FILE}.mark`), 'utf8'))).toEqual(mark(process.pid));
    releaseBoot(home);
    expect(await fsp.readdir(home)).toEqual([]);
  });
});

describe('claimBoot', () => {
  it('claims a free home with its own number', async () => {
    expect(await claimBoot(home, machine(0, null))).toBe(true);
    expect(await holder()).toBe(String(process.pid));
  });

  it('leaves the start to the process that wrote the marker', async () => {
    marker('4242');
    expect(await claimBoot(home, machine(4242, WRITTEN - 2_000))).toBe(false);
    expect(await holder()).toBe('4242');
  });

  it('another program that got the number later is no start: the claim is taken over', async () => {
    marker('4242');
    expect(await claimBoot(home, machine(4242, WRITTEN + 3_600_000))).toBe(true);
    expect(await holder()).toBe(String(process.pid));
  });

  it('a living process whose birth cannot be read counts as the writer', async () => {
    marker('4242');
    expect(await claimBoot(home, machine(4242, null))).toBe(false);
  });

  it('a gone process and an old marker without a number are stale; one being written this moment is not', async () => {
    marker('4242');
    expect(await claimBoot(home, machine(1, null))).toBe(true);
    marker('');
    expect(await claimBoot(home, machine(1, null))).toBe(true);
    marker('', Date.now());
    expect(await claimBoot(home, machine(1, null))).toBe(false);
  });
});

describe('two starts over one stale marker', () => {
  /** A birth answer that comes when the spec lets it: Windows takes seconds for one. */
  function slowBirth(): { readonly probe: ClaimProbe; readonly asked: Promise<void>; readonly answer: () => void } {
    let asked = (): void => undefined;
    let answer = (): void => undefined;
    const wasAsked = new Promise<void>((resolve) => (asked = resolve));
    const born = new Promise<number>((resolve) => (answer = () => resolve(WRITTEN + 3_600_000)));
    const startMs = (pid: number): Promise<number | null> => (pid === 4242 ? (asked(), born) : Promise.resolve(null));
    return { probe: { alive: () => true, startMs }, asked: wasAsked, answer: () => answer() };
  }

  it('the slower one leaves the marker the faster one wrote meanwhile, and does not start', async () => {
    marker('4242');
    const slow = slowBirth();
    const second = claimBoot(home, slow.probe);
    await slow.asked;
    marker('777', WRITTEN + 60_000); // the faster one took the stale marker away and claimed
    slow.answer();
    expect(await second).toBe(false);
    expect(await holder()).toBe('777');
  });

  it('two that judged the same marker: one takes it away at a time, so no fresh claim is ever moved', async () => {
    marker('4242');
    const guard = path.join(home, `${BOOT_CLAIM_FILE}.taking`);
    writeFileSync(guard, '', 'utf8'); // the other one is about to take it away
    expect(await claimBoot(home, machine(0, null))).toBe(false);
    expect(await holder()).toBe('4242');
    utimesSync(guard, new Date(WRITTEN), new Date(WRITTEN)); // it died there
    expect(await claimBoot(home, machine(0, null))).toBe(true);
    expect(await holder()).toBe(String(process.pid));
    expect(await fsp.readdir(home)).toEqual([BOOT_CLAIM_FILE]);
  });

  it('a guard or an empty marker dated ahead of the clock (it was set back) locks nobody out', async () => {
    const guard = path.join(home, `${BOOT_CLAIM_FILE}.taking`);
    const ahead = Date.now() + 3_600_000;
    marker('', ahead);
    writeFileSync(guard, '', 'utf8');
    utimesSync(guard, new Date(ahead), new Date(ahead));
    expect(await claimBoot(home, machine(0, null))).toBe(true);
    expect(await holder()).toBe(String(process.pid));
  });

  it('a service that came up while the marker was judged keeps the second one out', async () => {
    const server: Server = createServer((_request, response) => response.end('{}'));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      marker('4242');
      const slow = slowBirth();
      const second = whyNotStart(home, slow.probe);
      await slow.asked;
      rmSync(path.join(home, BOOT_CLAIM_FILE)); // the faster one is up and has ended its claim
      const lock = { version: SERVICE_LOCK_VERSION, pid: 777, build: 'b', startedAt: '', home, vaultPath: 'V', port: (server.address() as AddressInfo).port, token: 't', mode: 'background', components: {} };
      await writeServiceLock(home, lock as unknown as ServiceLock);
      slow.answer();
      expect(await second).toContain('already running (pid 777)');
      await expect(holder()).rejects.toThrow();
    } finally {
      server.close();
    }
  });
});
