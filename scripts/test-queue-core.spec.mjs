import { describe, expect, it } from 'vitest';
import {
  POLL_MS,
  REPRINT_MS,
  acquire,
  blockersOf,
  bypassOf,
  canRun,
  duration,
  kindOf,
  kindOfE2e,
  kindOfPlan,
  lightSlots,
  summaryLine,
  waitingLines,
} from './test-queue-core.mjs';

/** One machine: a ticket store, a clock that moves only by sleeping, a set of living pids. */
function machine({ slots = 2, start = 1_000_000 } = {}) {
  const tickets = new Map();
  const world = { now: start, dead: new Set(), lines: [], onSleep: [] };
  const store = {
    list: () => [...tickets.values()].map((t) => ({ ...t })),
    create: (t) => (tickets.has(t.seq) ? false : (tickets.set(t.seq, { ...t }), true)),
    write: (t) => void tickets.set(t.seq, { ...t }),
    remove: (t) => {
      if (tickets.get(t.seq)?.pid === t.pid) tickets.delete(t.seq);
    },
  };
  const deps = (lines = world.lines) => ({
    store,
    slots,
    now: () => world.now,
    alive: (list) => list.filter((t) => !world.dead.has(t.pid)),
    say: (line) => lines.push(line),
    sleep: async (ms) => {
      world.now += ms;
      for (const hook of world.onSleep.splice(0)) hook();
    },
  });
  const run = (pid, kind, script = 'test:affected', lines) =>
    acquire({ kind, script, worktree: `E:/wt/${pid}`, pid, born: pid }, deps(lines));
  return { world, store, tickets, run };
}

const ticket = (seq, kind, state = 'waiting', more = {}) => ({
  seq,
  kind,
  state,
  script: 'test:all',
  worktree: `E:/wt/${seq}`,
  pid: seq,
  enqueuedAt: 0,
  startedAt: state === 'running' ? 0 : null,
  ...more,
});

describe('the rules of the queue', () => {
  it('a gate runs alone: anything ahead of it or running keeps it waiting', () => {
    expect(canRun([ticket(1, 'heavy')], ticket(1, 'heavy'), 4)).toBe(true);
    expect(canRun([ticket(1, 'light', 'running'), ticket(2, 'heavy')], ticket(2, 'heavy'), 4)).toBe(false);
    expect(canRun([ticket(1, 'heavy'), ticket(2, 'heavy')], ticket(2, 'heavy'), 4)).toBe(false);
  });

  it('light runs share the slots and never run beside a gate', () => {
    const three = [ticket(1, 'light', 'running'), ticket(2, 'light', 'running'), ticket(3, 'light')];
    expect(canRun(three, three[2], 3)).toBe(true);
    expect(canRun(three, three[2], 2)).toBe(false);
    expect(canRun([ticket(1, 'heavy', 'running'), ticket(2, 'light')], ticket(2, 'light'), 4)).toBe(false);
  });

  it('a light run does not pass a gate that waits ahead of it', () => {
    const queue = [ticket(1, 'light', 'running'), ticket(2, 'heavy'), ticket(3, 'light')];
    expect(canRun(queue, queue[2], 4)).toBe(false);
  });

  it('a running ticket behind in number still blocks', () => {
    expect(blockersOf([ticket(5, 'heavy', 'running'), ticket(3, 'heavy')], ticket(3, 'heavy')).map((t) => t.seq)).toEqual([5]);
  });

  it('the slot count follows the cores, between one and four', () => {
    expect([2, 8, 16, 32, 64].map(lightSlots)).toEqual([1, 1, 2, 4, 4]);
  });

  it('classes the scripts', () => {
    expect(kindOf('test:all')).toBe('heavy');
    expect(kindOf('test:plugins', ['shared'])).toBe('heavy');
    expect(kindOf('test:app')).toBe('heavy');
    expect(kindOf('test:app', ['src/app/x.spec.ts'])).toBe('light');
    expect(kindOf('test:plugin', ['tags'])).toBe('light');
    expect(kindOf('test:plugin', ['tags', '--watch'])).toBeNull();
    expect(kindOf('test', ['--watch=false'])).toBe('heavy');
    expect(kindOf('test')).toBeNull();
    expect(kindOf('typecheck')).toBeNull();
  });

  it('an e2e run is a gate on the config workers, light on one worker, and needs no place when it runs no test', () => {
    expect(kindOfE2e()).toBe('heavy');
    expect(kindOfE2e(['e2e/flow/flow-b-concept.spec.ts'])).toBe('heavy');
    expect(kindOfE2e(['e2e/x.spec.ts', '--workers', '1'])).toBe('light');
    expect(kindOfE2e(['e2e/x.spec.ts', '-j', '1', '--repeat-each', '3'])).toBe('light');
    expect(kindOfE2e(['--workers=1'])).toBe('light');
    expect(kindOfE2e(['--workers=2'])).toBe('heavy');
    expect(kindOfE2e([], { DREY_E2E_WORKERS: '1' })).toBe('light');
    expect(kindOfE2e(['--workers', '4'], { DREY_E2E_WORKERS: '1' })).toBe('heavy');
    expect(kindOfE2e(['--list'])).toBeNull();
    expect(kindOfE2e(['--ui'])).toBeNull();
  });

  it('test:affected is a gate only when it runs a suite', () => {
    expect(kindOfPlan([{ id: 'typecheck' }, { id: 'cycles' }, { id: 'lint' }])).toBeNull();
    expect(kindOfPlan([{ id: 'typecheck' }, { id: 'vitest' }])).toBe('heavy');
    expect(kindOfPlan([{ id: 'angular:drey' }])).toBe('heavy');
  });

  it('the escape hatch and a nested script skip the queue', () => {
    expect(bypassOf({})).toBeNull();
    expect(bypassOf({ DREY_TEST_QUEUE: 'off' })).toBe('off');
    expect(bypassOf({ DREY_TEST_QUEUE: '1' })).toBeNull();
    expect(bypassOf({ DREY_TEST_QUEUE_HELD: '17' })).toBe('held');
  });
});

describe('what a run prints', () => {
  it('names its place and who is ahead: worktree, script, pid, for how long', () => {
    const queue = [
      ticket(1, 'heavy', 'running', { startedAt: 60_000 }),
      ticket(2, 'light', 'waiting', { script: 'test:plugin tags', enqueuedAt: 100_000 }),
      ticket(3, 'heavy', 'waiting', { script: 'test:affected', enqueuedAt: 120_000 }),
    ];
    const lines = waitingLines(queue, queue[2], 432_000);
    expect(lines[0]).toBe(
      'test queue: waiting  test:affected (heavy)  position 3: 1 running, 1 waiting ahead  waited 5 min 12 s',
    );
    expect(lines[1]).toContain('running  test:all (heavy)  E:/wt/1  pid 1  for 6 min 12 s');
    expect(lines[2]).toContain('waiting  test:plugin tags (light)  E:/wt/2  pid 2  for 5 min 32 s');
    expect(lines).toHaveLength(3);
  });

  it('reports the time waited apart from the time run', () => {
    expect(summaryLine('test:affected', 192_040, 301_400)).toBe('test queue  test:affected  waited 192.0 s  ran 301.4 s');
    expect([duration(900), duration(59_600), duration(3_700_000)]).toEqual(['1 s', '1 min 0 s', '1 h 1 min']);
  });
});

describe('acquire', () => {
  it('an empty queue is entered at once, without a line', async () => {
    const m = machine();
    const lease = await m.run(1, 'heavy');
    expect(lease.waitedMs).toBe(0);
    expect(m.world.lines).toEqual([]);
    expect([...m.tickets.values()].map((t) => t.state)).toEqual(['running']);
    lease.release();
    expect(m.tickets.size).toBe(0);
  });

  it('gates run one at a time, in the order they came', async () => {
    const m = machine();
    const first = await m.run(1, 'heavy');
    const order = [];
    const second = m.run(2, 'heavy').then((lease) => (order.push(2), lease));
    const third = m.run(3, 'heavy').then((lease) => (order.push(3), lease));
    m.world.onSleep.push(() => first.release());
    const leaseTwo = await second;
    expect(order).toEqual([2]);
    expect(leaseTwo.waitedMs).toBeGreaterThanOrEqual(POLL_MS);
    leaseTwo.release();
    (await third).release();
    expect(order).toEqual([2, 3]);
  });

  it('a waiting run prints at once, again at the calm interval, and when it starts', async () => {
    const m = machine();
    const holder = await m.run(1, 'heavy', 'test:all');
    const lines = [];
    let sleeps = 0;
    const count = () => {
      if (++sleeps * POLL_MS > REPRINT_MS + POLL_MS) holder.release();
      else m.world.onSleep.push(count);
    };
    m.world.onSleep.push(count);
    const lease = await m.run(2, 'heavy', 'test:affected', lines);
    const heads = lines.filter((l) => l.startsWith('test queue: waiting'));
    expect(heads).toHaveLength(2);
    expect(lines[1]).toContain('running  test:all (heavy)  E:/wt/1  pid 1');
    expect(lines.at(-1)).toContain('test queue: running now  test:affected  after');
    expect(lease.waitedMs).toBe(sleeps * POLL_MS);
  });

  it('a holder that died does not block: the next one clears its ticket and runs', async () => {
    const m = machine();
    await m.run(1, 'heavy');
    m.world.onSleep.push(() => m.world.dead.add(1));
    const lease = await m.run(2, 'heavy');
    expect(lease.waitedMs).toBe(POLL_MS);
    expect([...m.tickets.values()].map((t) => t.pid)).toEqual([2]);
  });

  it('a living holder is never released by its age', async () => {
    const m = machine();
    const holder = await m.run(1, 'heavy');
    let sleeps = 0;
    const day = () => {
      m.world.now += 3_600_000;
      if (++sleeps === 24) holder.release();
      else m.world.onSleep.push(day);
    };
    m.world.onSleep.push(day);
    const lease = await m.run(2, 'heavy');
    expect(sleeps).toBe(24);
    expect(lease.waitedMs).toBeGreaterThan(24 * 3_600_000);
  });

  it('light runs fill the slots; the next waits for one of them, a gate for all', async () => {
    const m = machine({ slots: 2 });
    const a = await m.run(1, 'light');
    const b = await m.run(2, 'light');
    expect(a.waitedMs + b.waitedMs).toBe(0);
    const order = [];
    const light = m.run(3, 'light').then((lease) => (order.push('light'), lease));
    const gate = m.run(4, 'heavy').then((lease) => (order.push('gate'), lease));
    m.world.onSleep.push(() => a.release());
    const third = await light;
    expect(order).toEqual(['light']);
    m.world.onSleep.push(() => (b.release(), third.release()));
    await gate;
    expect(order).toEqual(['light', 'gate']);
  });

  it('two runs that take the same number get different ones', async () => {
    const m = machine();
    const a = await m.run(1, 'light');
    const b = await m.run(2, 'light');
    expect(a.ticket.seq).not.toBe(b.ticket.seq);
    expect(b.ticket.seq).toBeGreaterThan(a.ticket.seq);
  });

  it('two gates that both claimed step back, and the one ahead runs', async () => {
    const m = machine();
    // The race: a ticket ahead appears, already running, between this run's look and its claim.
    const real = m.store.write;
    let raced = false;
    m.store.write = (t) => {
      real(t);
      if (!raced && t.state === 'running') {
        raced = true;
        m.tickets.set(5, ticket(5, 'heavy', 'running', { pid: 99 }));
        m.world.onSleep.push(() => m.tickets.delete(5));
      }
    };
    const lease = await m.run(1, 'heavy');
    expect(lease.waitedMs).toBe(POLL_MS);
    expect(m.world.lines[0]).toContain('test queue: waiting');
  });

  it('a run whose ticket was cleared by mistake queues again', async () => {
    const m = machine();
    const holder = await m.run(1, 'heavy');
    m.world.onSleep.push(() => {
      for (const t of m.tickets.values()) if (t.pid === 2) m.tickets.delete(t.seq);
      m.world.onSleep.push(() => holder.release());
    });
    const lease = await m.run(2, 'heavy');
    expect(lease.ticket.state).toBe('running');
    expect([...m.tickets.values()].map((t) => t.pid)).toEqual([2]);
  });
});
