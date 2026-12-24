/**
 * The machine-wide queue of test runs (req-910) as logic without a disk, a
 * clock or a process table: the runner (`test-queue.mjs`) hands those in
 * through `deps`, the spec hands in fakes.
 *
 * A run is a ticket: `{ seq, kind, state, script, worktree, pid, born,
 * enqueuedAt, startedAt }`. `seq` orders the queue (first come, first
 * served), `kind` is `heavy` (a gate: alone on the machine) or `light`
 * (one plugin's specs: a few beside each other, never beside a gate),
 * `state` is `waiting` or `running`.
 *
 * There is no lock around the queue. A ticket is created under a number
 * nobody else holds (`store.create` is exclusive), and a run starts when
 * nothing that conflicts with it stands ahead of it or is running. Two
 * runs that both decided to start find each other in the check after the
 * claim and both step back; the one ahead then goes first.
 *
 * `deps`:
 *   store.list()            every ticket on disk
 *   store.create(ticket)    false when that `seq` is taken
 *   store.write(ticket)     replace a ticket this run owns
 *   store.remove(ticket)    delete it (only when it still is that process's)
 *   alive(tickets)          the tickets whose process still exists
 *   now()                   milliseconds
 *   sleep(ms)               a promise
 *   say(line)               one line of output
 *   slots                   light runs that may run beside each other
 */

export const POLL_MS = 2_000;
export const REPRINT_MS = 30_000;

/**
 * Light runs beside each other. A light run is one vitest run under the
 * config's own cap of four workers, so `cores / 8` slots keep the workers
 * at half the cores; the other half is for the processes the specs spawn
 * and for the virus scanner. Never more than four: past that the scarce
 * resource is process creation, not cores (docs/testing-flakes.md).
 */
export function lightSlots(cores) {
  return Math.max(1, Math.min(4, Math.floor(cores / 8)));
}

/** `off`: the owner's escape hatch. `held`: a script started by a run that holds the queue. */
export function bypassOf(env) {
  if (env.DREY_TEST_QUEUE_HELD) return 'held';
  return env.DREY_TEST_QUEUE === 'off' ? 'off' : null;
}

/** Which kind a script's run is; `null` runs without the queue. */
export function kindOf(script, args = []) {
  switch (script) {
    case 'test:all':
    case 'test:plugins':
      return 'heavy';
    case 'test:app':
      return args.length ? 'light' : 'heavy';
    case 'test:plugin':
      // A watch run holds its place for hours and is idle most of them.
      return args.includes('--watch') ? null : 'light';
    case 'test':
      return args.includes('--watch=false') || args.includes('--no-watch') ? 'heavy' : null;
    default:
      return null;
  }
}

/**
 * A Playwright run (`e2e:gate`, `e2e:run`, `e2e`): Electron apps, Drey Services, dk and git. On the
 * config's workers it is a gate, alone on the machine (owner 2026-12-20: two whole runs in a row each lost a
 * different test to load from other sessions' vitest runs). One worker (`--workers 1`, `-j 1`,
 * `DREY_E2E_WORKERS=1`) is light. Listing, the UI mode and help run no test and need no place.
 */
export function kindOfE2e(args = [], env = {}) {
  if (args.some((a) => ['--list', '--ui', '--help', '-h'].includes(a))) return null;
  const at = args.findIndex((a) => a === '--workers' || a === '-j');
  const inline = args.find((a) => a.startsWith('--workers='))?.slice('--workers='.length);
  const workers = at >= 0 ? args[at + 1] : (inline ?? env.DREY_E2E_WORKERS);
  return String(workers) === '1' ? 'light' : 'heavy';
}

/** `test:affected`: a gate when it runs a suite; typecheck, cycles and lint alone need no place. */
export function kindOfPlan(steps) {
  return steps.some((s) => s.id === 'vitest' || s.id.startsWith('angular:')) ? 'heavy' : null;
}

const bySeq = (a, b) => a.seq - b.seq;

/** What keeps `me` from running: every ticket ahead of it and every running one. */
export function blockersOf(tickets, me) {
  return tickets.filter((t) => t.seq !== me.seq && (t.seq < me.seq || t.state === 'running')).sort(bySeq);
}

export function canRun(tickets, me, slots) {
  const blockers = blockersOf(tickets, me);
  if (me.kind === 'heavy') return blockers.length === 0;
  return !blockers.some((t) => t.kind === 'heavy') && blockers.length < slots;
}

export function duration(ms) {
  const seconds = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h) return `${h} h ${m} min`;
  return m ? `${m} min ${s} s` : `${s} s`;
}

/**
 * The lines a waiting run prints: its place, then who is ahead of it. Times
 * are durations, never a time of day: the first date a process writes out
 * takes seconds on a busy machine, and a growing figure is what tells a
 * waiting run from a hung one.
 */
export function waitingLines(tickets, me, now) {
  const blockers = blockersOf(tickets, me);
  const running = blockers.filter((t) => t.state === 'running').length;
  const lines = [
    `test queue: waiting  ${me.script} (${me.kind})  position ${blockers.length + 1}: ` +
      `${running} running, ${blockers.length - running} waiting ahead  waited ${duration(now - me.enqueuedAt)}`,
  ];
  for (const t of blockers) {
    const since = t.state === 'running' ? t.startedAt : t.enqueuedAt;
    lines.push(
      `  ${t.state.padEnd(7)}  ${t.script} (${t.kind})  ${t.worktree}  pid ${t.pid ?? '?'}  ` +
        `for ${duration(now - since)}`,
    );
  }
  return lines;
}

/** The closing line: the time in the queue apart from the time the run took. */
export function summaryLine(script, waitedMs, ranMs) {
  return `test queue  ${script}  waited ${(waitedMs / 1000).toFixed(1)} s  ran ${(ranMs / 1000).toFixed(1)} s`;
}

function enqueue(request, deps) {
  for (;;) {
    const now = deps.now();
    // The clock as the number: a number is not handed out twice, even after its ticket is gone.
    const seq = Math.max(now, ...deps.store.list().map((t) => t.seq + 1));
    const ticket = { ...request, seq, state: 'waiting', enqueuedAt: now, startedAt: null };
    if (deps.store.create(ticket)) return ticket;
  }
}

/** The tickets of living processes; the dead ones' are cleared on the way. */
function liveTickets(deps) {
  const all = deps.store.list();
  const live = new Set(deps.alive(all));
  for (const t of all) if (!live.has(t)) deps.store.remove(t);
  return all.filter((t) => live.has(t));
}

function claim(me, deps) {
  deps.store.write({ ...me, state: 'running', startedAt: deps.now() });
  if (canRun(liveTickets(deps), me, deps.slots)) return true;
  deps.store.write(me);
  return false;
}

/**
 * Waits for this run's turn. Resolves with the ticket, the time waited and
 * `release()`; the caller releases when the run ends, however it ends.
 */
export async function acquire(request, deps) {
  const enqueuedAt = deps.now();
  let me = enqueue(request, deps);
  let lastPrint = -Infinity;
  for (;;) {
    const tickets = liveTickets(deps);
    if (!tickets.some((t) => t.seq === me.seq && t.pid === me.pid)) {
      me = enqueue(request, deps);
      continue;
    }
    if (canRun(tickets, me, deps.slots) && claim(me, deps)) break;
    const now = deps.now();
    if (now - lastPrint >= REPRINT_MS) {
      for (const line of waitingLines(tickets, { ...me, enqueuedAt }, now)) deps.say(line);
      lastPrint = now;
    }
    await deps.sleep(POLL_MS);
  }
  const startedAt = deps.now();
  const ticket = { ...me, state: 'running', startedAt };
  if (lastPrint !== -Infinity) deps.say(`test queue: running now  ${me.script}  after ${duration(startedAt - enqueuedAt)} in the queue`);
  return { ticket, startedAt, waitedMs: startedAt - enqueuedAt, release: () => deps.store.remove(ticket) };
}
