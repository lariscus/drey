/**
 * The machine-wide queue of test runs (req-910), the half that touches the
 * machine: tickets as files, the process table, the signals. The rules are
 * in `test-queue-core.mjs`, specced beside it.
 *
 * A test script calls `await enterTestQueue(script, kind)` before it starts
 * its work and goes on when it is this run's turn. The place is given back
 * when the process ends -- by its exit code, by Ctrl+C or by a crash: a
 * ticket whose process is gone is cleared by whoever looks next.
 *
 * Where the tickets live: `~/.drey-test-queue/`. Every worktree has its
 * own `scripts/`, so the queue cannot live in a checkout. It is the home
 * folder, not `%LOCALAPPDATA%` or the temp folder (which is under it): a
 * packaged desktop app, the one the agent sessions run in among them, gets
 * a private copy of AppData, and a queue there would be one queue per app
 * rather than one per machine. `DREY_TEST_QUEUE_DIR` moves it (the spec of
 * two real processes uses that).
 *
 * `DREY_TEST_QUEUE=off` runs without the queue: the owner's own decision,
 * never an agent's way past a wait. `DREY_TEST_QUEUE_HELD` is set by a run
 * that holds a place, so the scripts it starts (`test:all` runs `test:app`)
 * do not wait for their own parent.
 */
import { linkSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { availableParallelism, homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { acquire, bypassOf, lightSlots, summaryLine } from './test-queue-core.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const GARBAGE_MS = 10_000;

export const queueDir = () => process.env.DREY_TEST_QUEUE_DIR || path.join(homedir(), '.drey-test-queue');

/** Windows refuses a rename or a delete for a moment while another process reads the file. */
function insist(action) {
  for (let attempt = 0; ; attempt++) {
    try {
      return action();
    } catch (error) {
      if (attempt >= 20 || !['EPERM', 'EBUSY', 'EACCES'].includes(error.code)) throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
    }
  }
}

export function fileStore(dir) {
  mkdirSync(dir, { recursive: true });
  const fileOf = (seq) => path.join(dir, `${seq}.json`);
  const draft = (ticket) => {
    const tmp = path.join(dir, `${ticket.seq}.${process.pid}.tmp`);
    writeFileSync(tmp, JSON.stringify(ticket));
    return tmp;
  };
  const read = (seq) => {
    let text;
    try {
      text = readFileSync(fileOf(seq), 'utf8');
      return JSON.parse(text);
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      // Unreadable right now, or no ticket at all: it holds its place until it is old.
      const garbage = text !== undefined && Date.now() - (statSync(fileOf(seq), { throwIfNoEntry: false })?.mtimeMs ?? Date.now()) > GARBAGE_MS;
      if (garbage) rmSync(fileOf(seq), { force: true });
      return garbage ? null : { seq, kind: 'heavy', state: 'waiting', script: '?', worktree: '?', pid: null, born: null, enqueuedAt: Date.now() };
    }
  };
  return {
    list: () =>
      readdirSync(dir)
        .map((name) => /^(\d+)\.json$/.exec(name))
        .filter(Boolean)
        .map((match) => read(Number(match[1])))
        .filter(Boolean),
    create(ticket) {
      const tmp = draft(ticket);
      try {
        // A hard link fails when the name exists and never shows a half-written file.
        linkSync(tmp, fileOf(ticket.seq));
        return true;
      } catch (error) {
        if (error.code === 'EEXIST') return false;
        throw error;
      } finally {
        rmSync(tmp, { force: true });
      }
    },
    write(ticket) {
      const tmp = draft(ticket);
      insist(() => renameSync(tmp, fileOf(ticket.seq)));
    },
    remove(ticket) {
      try {
        const current = read(ticket.seq);
        if (current && current.pid === ticket.pid && current.born === ticket.born) insist(() => rmSync(fileOf(ticket.seq), { force: true }));
      } catch {
        // Left behind: its process is gone, the next look clears it.
      }
    },
  };
}

function pidRuns(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
}

const PIPE_ROOT = '\\\\.\\pipe\\';

/**
 * A sign of life that cannot outlive the process: a named pipe the system
 * closes when the process ends, however it ends, and that stays open while
 * the process is busy in a synchronous child. Windows only; elsewhere a
 * ticket goes by its pid alone.
 */
async function openBeacon(identity) {
  if (process.platform !== 'win32') return null;
  const name = `drey-test-queue-${identity.pid}-${identity.born}`;
  const server = createServer();
  const listening = new Promise((resolve) => {
    server.once('listening', () => resolve(name));
    server.once('error', () => resolve(null));
  });
  server.listen(PIPE_ROOT + name);
  server.unref();
  return listening;
}

/**
 * A ticket lives while its process does -- never by its age. A pid alone
 * is not the process: Windows hands a dead process's pid to the next one,
 * so a ticket with a beacon also needs its pipe to exist.
 */
export function livenessCheck() {
  return (tickets) => {
    let pipes = null;
    try {
      if (tickets.some((t) => t.beacon)) pipes = new Set(readdirSync(PIPE_ROOT));
    } catch {
      // The pipes cannot be listed: the pid decides alone.
    }
    return tickets.filter((t) => t.pid === null || (pidRuns(t.pid) && (!t.beacon || !pipes || pipes.has(t.beacon))));
  };
}

/**
 * Waits for this run's turn; returns at once (null) for `kind` null, the escape hatch and a nested script.
 * Resolves with `{ waitedMs }` once the place is held, so a caller can report the wait apart from the run.
 */
export async function enterTestQueue(script, kind) {
  if (!kind) return null;
  const bypass = bypassOf(process.env);
  if (bypass === 'held') return null;
  if (bypass === 'off') {
    console.log(`test queue: skipped for ${script} (DREY_TEST_QUEUE=off)`);
    return null;
  }
  const store = fileStore(queueDir());
  const identity = { pid: process.pid, born: Date.now() - Math.round(process.uptime() * 1000) };
  let lease = null;
  process.on('exit', () => {
    try {
      for (const t of store.list()) if (t.pid === identity.pid && t.born === identity.born) store.remove(t);
    } catch {
      // The ticket stays; its process is gone, the next look clears it.
    }
    if (lease) console.log(summaryLine(script, lease.waitedMs, Date.now() - lease.startedAt));
  });
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGBREAK', 'SIGHUP']) process.on(signal, () => process.exit(130));
  lease = await acquire(
    { kind, script, worktree: repoRoot, ...identity, beacon: await openBeacon(identity) },
    {
      store,
      alive: livenessCheck(),
      now: Date.now,
      sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
      say: (line) => console.log(line),
      slots: lightSlots(availableParallelism()),
    },
  );
  process.env.DREY_TEST_QUEUE_HELD = String(lease.ticket.seq);
  return { waitedMs: lease.waitedMs };
}
