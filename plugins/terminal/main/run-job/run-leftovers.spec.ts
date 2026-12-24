import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RunJob } from './run-job';
import { RunLeftovers } from './run-leftovers';

class FakeJob implements RunJob {
  asked = 0;
  closed = false;
  constructor(
    readonly name: string,
    public inside: readonly string[] | null,
  ) {}
  async assign(): Promise<boolean> {
    return true;
  }
  async programs(): Promise<readonly string[] | null> {
    this.asked += 1;
    return this.inside;
  }
  readonly end = vi.fn(async () => {
    this.inside = [];
    return true;
  });
  close(): void {
    this.closed = true;
  }
}

function setup() {
  const logs: string[] = [];
  const heard: string[][] = [];
  return { logs, heard, leftovers: new RunLeftovers((line) => logs.push(line)), changed: (programs: readonly string[]) => void heard.push([...programs]) };
}

describe('RunLeftovers', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('follows a program that ends by itself, and asks nothing once nothing is left', async () => {
    const { leftovers, heard, changed } = setup();
    const job = new FakeJob('a', ['MyApp', 'node']);
    leftovers.take('run-1', job, changed);
    await vi.advanceTimersByTimeAsync(600);
    expect(heard).toEqual([['MyApp', 'node']]);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(heard).toHaveLength(1);
    job.inside = ['MyApp'];
    await vi.advanceTimersByTimeAsync(2_000);
    job.inside = [];
    await vi.advanceTimersByTimeAsync(2_000);
    expect(heard).toEqual([['MyApp', 'node'], ['MyApp'], []]);
    expect(job.closed).toBe(true);
    const asked = job.asked;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(job.asked).toBe(asked);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('says nothing of a command that left nothing', async () => {
    const { leftovers, heard, changed } = setup();
    const job = new FakeJob('a', []);
    leftovers.take('run-1', job, changed);
    await vi.advanceTimersByTimeAsync(600);
    expect(heard).toEqual([]);
    expect(job.closed).toBe(true);
  });

  it('ends what one command left and no other', async () => {
    const { leftovers, heard, changed } = setup();
    const [one, two] = [new FakeJob('a', ['one']), new FakeJob('b', ['two'])];
    leftovers.take('run-1', one, changed);
    leftovers.take('run-2', two, () => undefined);
    await leftovers.look();
    expect(leftovers.programs()).toEqual(['one', 'two']);
    await leftovers.end('run-1');
    expect(heard.at(-1)).toEqual([]);
    expect(two.end).not.toHaveBeenCalled();
    expect(leftovers.programs()).toEqual(['two']);
  });

  it('keeps showing what could not be ended', async () => {
    const { leftovers, logs, changed } = setup();
    const job = new FakeJob('a', ['stubborn']);
    job.end.mockResolvedValue(false);
    leftovers.take('run-1', job, changed);
    await leftovers.end('run-1');
    expect(leftovers.programs()).toEqual(['stubborn']);
    expect(logs).toHaveLength(1);
  });

  it('gives up and says so in the log when nobody can tell any more', async () => {
    const { leftovers, heard, logs, changed } = setup();
    const job = new FakeJob('a', ['MyApp']);
    leftovers.take('run-1', job, changed);
    await leftovers.look();
    job.inside = null;
    await leftovers.look();
    expect(heard).toEqual([['MyApp'], []]);
    expect(logs).toHaveLength(1);
  });

  it('hands over every job at quit, also one whose command ended a moment ago', async () => {
    const { leftovers, changed } = setup();
    leftovers.take('run-1', new FakeJob('a', ['MyApp']), changed);
    expect(leftovers.release()).toEqual(['a']);
    expect(leftovers.release()).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });
});
