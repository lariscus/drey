import { describe, expect, it } from 'vitest';
import { endingOf } from './linux-end';
import { parseStat, type LinuxProcess } from './linux-processes';

/** What the end of a terminal reaches on Linux, over a made-up list of processes, so that it is checked on every system. */
const proc = (pid: number, parentPid: number, session: number, startedAt = pid): LinuxProcess => ({ pid, name: `p${pid}`, parentPid, group: pid, session, foreground: -1, startedAt, ended: false });

const SHELL = proc(100, 50, 100);
const DREY = [proc(1, 0, 1), proc(50, 1, 50)];

/** `stubborn` does not listen to the hangup, `foreign` is another user's. Returns whom a signal reached, and what still runs. */
function end(family: readonly LinuxProcess[], { stubborn = [], foreign = [], changes = {} }: { stubborn?: readonly number[]; foreign?: readonly number[]; changes?: Record<number, (all: LinuxProcess[]) => LinuxProcess[]> } = {}) {
  let all = [...DREY, ...family];
  let [now, looks] = [0, 0];
  const sent: string[] = [];
  const ending = endingOf(SHELL.pid, 100, {
    list: () => (all = (changes[looks++] ?? ((same) => same))(all)),
    now: () => now,
    signal: ({ pid }, signal) => {
      if (foreign.includes(pid)) {
        throw new Error('EPERM');
      }
      sent.push(`${signal} ${pid}`);
      if (signal === 'SIGKILL' || (signal === 'SIGHUP' && !stubborn.includes(pid))) {
        all = all.filter((one) => one.pid !== pid);
      }
    },
  });
  let step = ending.next();
  for (; step.done !== true; step = ending.next()) {
    now += step.value;
  }
  return { sent, answer: step.value, left: all.map(({ pid }) => pid) };
}

describe('the end of a terminal on Linux', () => {
  it('reaches what the shell started over every level, and what lost its parent in its session', () => {
    const { answer, left } = end([SHELL, proc(101, 100, 100), proc(102, 101, 102), proc(103, 102, 102), proc(104, 1, 100), proc(105, 1, 102)]);
    expect([answer, left]).toEqual([null, [1, 50]]);
  });

  it('leaves alone what is not proven to belong to the shell: Drey, its other programs, one that opened a session of its own and lost its parent', () => {
    const strangers = [proc(60, 50, 50), proc(90, 50, 90), proc(200, 1, 200)];
    const { sent, left } = end([SHELL, ...strangers]);
    expect(left).toEqual([1, 50, 60, 90, 200]);
    expect(sent).toEqual(['SIGHUP 100', 'SIGCONT 100']);
  });

  it('leaves alone a new process that got the number of one that ended meanwhile, and what that one started', () => {
    const reused = (all: LinuxProcess[]): LinuxProcess[] => [...all.filter(({ pid }) => pid !== 101), proc(101, 1, 101, 900), proc(300, 101, 101, 901)];
    const { sent, left } = end([SHELL, proc(101, 100, 101), proc(102, 100, 100)], { stubborn: [102], changes: { 1: reused } });
    expect(left).toEqual([1, 50, 101, 300]);
    expect(sent.filter((one) => / (101|300)$/.test(one))).toEqual(['SIGHUP 101', 'SIGCONT 101']);
  });

  it('kills what does not listen to the hangup, and what it started meanwhile', () => {
    const { sent, answer, left } = end([SHELL, proc(101, 100, 100)], { stubborn: [101], changes: { 2: (all) => [...all, proc(106, 101, 106)] } });
    expect([answer, left]).toEqual([null, [1, 50]]);
    expect(sent).toContain('SIGKILL 101');
  });

  it('finds the session of a shell that is gone already', () => {
    expect(end([proc(104, 1, 100), proc(200, 1, 200)]).left).toEqual([1, 50, 200]);
  });

  it('says what it could not end', () => {
    expect(end([SHELL, proc(101, 100, 100)], { foreign: [101] }).answer).toBe('p101 (101) did not end');
  });

  it('reads a name with brackets and blanks in it', () => {
    const stat = `42 (a) S (b) Z 7 42 42 34816 43 ${'0 '.repeat(13)}1234 0 0`;
    expect(parseStat(stat)).toEqual({ pid: 42, name: 'a) S (b', parentPid: 7, group: 42, session: 42, foreground: 43, startedAt: 1234, ended: true });
    expect(parseStat('')).toBeNull();
  });
});
