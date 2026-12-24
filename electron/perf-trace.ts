import { monitorEventLoopDelay } from 'node:perf_hooks';

type IntervalHistogram = ReturnType<typeof monitorEventLoopDelay>;
import { logLine } from './logger';

/**
 * Debug-only work tracer for the main process (D-161). Off unless the
 * process starts with `DREY_PERF_TRACE=1`; then every traced call is a
 * span `(component, op)` and spans are grouped into **bursts**: a burst
 * opens with the first span after a quiet spell and closes once no span
 * has been open for {@link QUIET_MS}. Per burst it logs one `[perf]` line
 * with the event loop's delay (max, p99) over the burst and, per
 * component and op, the count, the wall time from first start to last
 * end and the longest single call. The bursts are also kept on
 * `globalThis.__dreyPerf` for a measuring harness
 * (`scripts/perf/measure-vault-work.mjs`).
 *
 * Off, {@link PerfTrace.span} returns a shared no-op and costs one branch.
 */

const QUIET_MS = 1500;

export interface PerfOpStats {
  readonly component: string;
  readonly op: string;
  count: number;
  firstStart: number;
  lastEnd: number;
  maxMs: number;
  busyMs: number;
}

export interface PerfBurst {
  readonly start: number;
  end: number;
  loopMaxMs: number;
  loopP99Ms: number;
  readonly ops: PerfOpStats[];
}

interface PerfGlobal {
  readonly bursts: PerfBurst[];
  /** The loop-delay histogram since the last `resetLoop()`, for a harness's own windows. */
  loop(): { maxMs: number; p99Ms: number };
  resetLoop(): void;
  /** Whether a burst is open (a span is running or ended less than the quiet spell ago). */
  busy(): boolean;
  /** The main process's `performance.now()`, the clock the bursts are stamped on. */
  now(): number;
  /** The spans running now, oldest first. */
  openSpans(): { component: string; op: string; ageMs: number }[];
}

interface OpenSpan {
  readonly component: string;
  readonly op: string;
  readonly start: number;
}

const NOOP = (): void => undefined;

export class PerfTrace {
  private readonly bursts: PerfBurst[] = [];
  private current: PerfBurst | null = null;
  private byKey = new Map<string, PerfOpStats>();
  private readonly open = new Set<OpenSpan>();
  private quietTimer: NodeJS.Timeout | null = null;
  private readonly burstLoop: IntervalHistogram | null;
  private readonly harnessLoop: IntervalHistogram | null;

  constructor(readonly enabled: boolean) {
    this.burstLoop = enabled ? monitorEventLoopDelay({ resolution: 5 }) : null;
    this.harnessLoop = enabled ? monitorEventLoopDelay({ resolution: 5 }) : null;
    if (enabled) {
      this.burstLoop?.enable();
      this.harnessLoop?.enable();
      const shared: PerfGlobal = {
        bursts: this.bursts,
        loop: () => ({
          maxMs: (this.harnessLoop?.max ?? 0) / 1e6,
          p99Ms: (this.harnessLoop?.percentile(99) ?? 0) / 1e6,
        }),
        resetLoop: () => this.harnessLoop?.reset(),
        busy: () => this.current !== null,
        now: () => performance.now(),
        openSpans: () =>
          [...this.open].map((o) => ({ component: o.component, op: o.op, ageMs: performance.now() - o.start })),
      };
      (globalThis as { __dreyPerf?: PerfGlobal }).__dreyPerf = shared;
    }
  }

  /** Opens a span; call the returned function when the work ends. */
  span(component: string, op: string): () => void {
    if (!this.enabled) {
      return NOOP;
    }
    const span: OpenSpan = { component, op, start: performance.now() };
    this.openSpan(span);
    let ended = false;
    return () => {
      if (ended) {
        return;
      }
      ended = true;
      this.closeSpan(span, performance.now());
    };
  }

  /** Traces one promise-returning call. */
  async trace<T>(component: string, op: string, work: () => Promise<T>): Promise<T> {
    if (!this.enabled) {
      return work();
    }
    const end = this.span(component, op);
    try {
      return await work();
    } finally {
      end();
    }
  }

  private openSpan(span: OpenSpan): void {
    const now = span.start;
    if (this.quietTimer !== null) {
      clearTimeout(this.quietTimer);
      this.quietTimer = null;
    }
    if (this.current === null) {
      this.burstLoop?.reset();
      this.current = { start: now, end: now, loopMaxMs: 0, loopP99Ms: 0, ops: [] };
      this.byKey = new Map();
    }
    this.open.add(span);
  }

  private closeSpan(span: OpenSpan, end: number): void {
    const { component, op, start } = span;
    this.open.delete(span);
    const burst = this.current;
    if (burst === null) {
      return;
    }
    const key = `${component}\u0000${op}`;
    let stats = this.byKey.get(key);
    if (stats === undefined) {
      stats = { component, op, count: 0, firstStart: start, lastEnd: end, maxMs: 0, busyMs: 0 };
      this.byKey.set(key, stats);
      burst.ops.push(stats);
    }
    stats.count++;
    stats.firstStart = Math.min(stats.firstStart, start);
    stats.lastEnd = Math.max(stats.lastEnd, end);
    stats.maxMs = Math.max(stats.maxMs, end - start);
    stats.busyMs += end - start;
    burst.end = Math.max(burst.end, end);
    if (this.open.size === 0) {
      this.quietTimer = setTimeout(() => this.closeBurst(), QUIET_MS);
      this.quietTimer.unref();
    }
  }

  private closeBurst(): void {
    this.quietTimer = null;
    const burst = this.current;
    if (burst === null || this.open.size > 0) {
      return;
    }
    this.current = null;
    burst.loopMaxMs = (this.burstLoop?.max ?? 0) / 1e6;
    burst.loopP99Ms = (this.burstLoop?.percentile(99) ?? 0) / 1e6;
    this.bursts.push(burst);
    const ops = [...burst.ops]
      .sort((a, b) => b.lastEnd - b.firstStart - (a.lastEnd - a.firstStart))
      .map(
        (s) =>
          `${s.component} ${s.op} ×${s.count} wall ${Math.round(s.lastEnd - s.firstStart)}ms max ${Math.round(s.maxMs)}ms`,
      )
      .join('; ');
    logLine(
      `[perf] burst at ${Math.round(burst.start)}ms, ${Math.round(burst.end - burst.start)}ms, loop max ${Math.round(
        burst.loopMaxMs,
      )}ms p99 ${Math.round(burst.loopP99Ms)}ms | ${ops}`,
    );
  }
}

/** Whether a vault path is a harness's probe (`DREY_PERF_PROBE`), never traced: tracing it would keep every burst open. */
export function isPerfProbe(path: string): boolean {
  return perfTrace.enabled && path === process.env['DREY_PERF_PROBE'];
}

/** The process-wide tracer; on only with `DREY_PERF_TRACE=1`. */
export const perfTrace = new PerfTrace(process.env['DREY_PERF_TRACE'] === '1');

/**
 * Wraps `ipcMain.handle` so every handler registered afterwards is traced
 * as `ipc <channel>` (plugin invokes as `ipc plugin:<id>.<method>`), except
 * a call whose first argument is `DREY_PERF_PROBE`. Call once, before the handlers are registered; a no-op when tracing is off.
 */
export function traceIpcHandlers(ipc: {
  handle(channel: string, listener: (event: unknown, ...args: unknown[]) => unknown): void;
}): void {
  if (!perfTrace.enabled) {
    return;
  }
  // A harness's own probe (a small read it repeats to time a "click")
  // names its path here; tracing it would keep every burst open.
  const probe = process.env['DREY_PERF_PROBE'] ?? null;
  const original = ipc.handle.bind(ipc);
  ipc.handle = (channel, listener) =>
    original(channel, (event, ...args) => {
      if (probe !== null && args[0] === probe) {
        return listener(event, ...args);
      }
      const first = args[0] as { pluginId?: unknown; method?: unknown } | undefined;
      const label =
        channel === 'plugin:invoke' && typeof first?.pluginId === 'string'
          ? `plugin:${first.pluginId}.${String(first.method)}`
          : channel;
      const end = perfTrace.span('ipc', label);
      try {
        const result = listener(event, ...args);
        if (result instanceof Promise) {
          return result.finally(end);
        }
        end();
        return result;
      } catch (error) {
        end();
        throw error;
      }
    });
}

/**
 * Traces the `git` processes the main process starts (the Git plugin's
 * runner) as `git <subcommand>` spans. Debug only; patches the
 * `child_process` module object in place, a no-op when tracing is off.
 */
export function traceGitProcesses(): void {
  if (!perfTrace.enabled) {
    return;
  }
  // The module object itself, not an interop copy: the runner's named
  // import reads `execFile` from it at call time.
  const cp = process.getBuiltinModule('node:child_process');
  const mutable = cp as { execFile: typeof cp.execFile };
  const original = cp.execFile;
  mutable.execFile = ((file: string, ...rest: unknown[]) => {
    const child = (original as (...a: unknown[]) => ReturnType<typeof cp.execFile>)(file, ...rest);
    if (/(^|[\\/])git(\.exe)?$/i.test(file)) {
      const argv = Array.isArray(rest[0]) ? (rest[0] as string[]) : [];
      const end = perfTrace.span('git', gitSubcommand(argv));
      child.once('close', end);
      child.once('error', end);
    }
    return child;
  }) as typeof cp.execFile;
}

/** The first argument that is neither an option nor the value of `-c` / `-C`. */
function gitSubcommand(argv: readonly string[]): string {
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '-c' || arg === '-C') {
      i++;
    } else if (!arg.startsWith('-')) {
      return arg;
    }
  }
  return '?';
}
