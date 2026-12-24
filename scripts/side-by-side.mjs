/**
 * Runs node scripts side by side, never more than a few: `npm run typecheck`, `npm run lint` and the check before
 * the block gate. Each child's output is kept whole and handed back, so the caller prints it in an order of its own.
 */
import { spawn } from 'node:child_process';
import { availableParallelism, freemem } from 'node:os';

const GIB = 1024 ** 3;
/** What one type program takes at most: the largest project of the tree holds 2 GB. */
const MEMORY_PER_JOB = 2 * GIB;
/** Other sessions work on the same machine. */
const MOST_JOBS = 4;

/** How many run at once: a quarter of the cores, no more than fit into the free memory, at least one. */
export function jobLimit({ cores = availableParallelism(), free = freemem(), most = MOST_JOBS } = {}) {
  return Math.max(1, Math.min(most, Math.floor(cores / 4), Math.floor(free / MEMORY_PER_JOB)));
}

/** `run(task)` for every task, `jobs` at a time, begun in the given order; the results in the order of the tasks. */
export async function sideBySide(tasks, jobs, run) {
  const results = new Array(tasks.length);
  let next = 0;
  const work = async () => {
    while (next < tasks.length) {
      const at = next++;
      results[at] = await run(tasks[at]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(jobs, tasks.length) }, work));
  return results;
}

const running = new Set();
let watching = false;

/** A caller that ends takes its children with it: on Windows they would go on. */
function endWithParent() {
  if (watching) return;
  watching = true;
  process.on('exit', () => running.forEach((child) => child.kill()));
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(signal, () => process.exit(130));
}

/**
 * One node process: `{ code, output, seconds, messages }`. `code` is 1 when it was killed or could not start, never
 * null; `input` is sent to it, and what it sends back is in `messages`.
 */
export function runNode(args, { cwd, env = process.env, input }) {
  endWithParent();
  const started = Date.now();
  return new Promise((resolve) => {
    const child = spawn(process.execPath, args, { cwd, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe', ...(input === undefined ? [] : ['ipc'])] });
    running.add(child);
    const chunks = [];
    const messages = [];
    child.stdout.on('data', (chunk) => chunks.push(chunk));
    child.stderr.on('data', (chunk) => chunks.push(chunk));
    child.on('message', (message) => messages.push(message));
    const end = (code, more = '') => {
      running.delete(child);
      resolve({ code, output: Buffer.concat(chunks).toString('utf8') + more, seconds: (Date.now() - started) / 1000, messages });
    };
    child.on('error', (error) => end(1, `could not start: ${error.message}\n`));
    child.on('close', (code, signal) => end(code ?? 1, signal ? `\nended by ${signal}\n` : ''));
    if (input !== undefined) child.send(input, () => undefined);
  });
}
