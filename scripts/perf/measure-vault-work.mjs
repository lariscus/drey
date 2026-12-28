/**
 * Measures the work a vault sets off in the built app (D-161).
 *
 * Launches the production build (`dist/`, `dist-electron/`, plugins) with a
 * throwaway profile and home, the given vault as the only registered one,
 * and the debug tracer on (`DREY_PERF_TRACE=1`, `electron/perf-trace.ts`).
 * Then it measures, each step on a quiet app:
 *
 * - **start**: launch -> main window shown -> Files tree visible -> the
 *   tag vocabulary answers -> the main process is quiet; the `[startup]`
 *   lines of the log, the boot burst per component, the event loop's
 *   delay and the latency of a small read every 100 ms (the "click").
 * - **save**, **rename** (preview + plain rename, the Files panel's F2 on
 *   a note nobody links to), **rename with links** (preview + link-aware
 *   rename of a linked note), **delete**, **chat write** (a new chat and
 *   one turn, `chat:appendBuild`), **focus** (a window focus event).
 *
 * Per step: the reply time, every traced burst it set off (per component:
 * count, wall time, longest call), the event loop's max/p99 delay, and the
 * small read's p50/p95/max while the work ran.
 *
 * Usage (after a build):
 *   node scripts/perf/measure-vault-work.mjs --vault <dir> [--out <json>] [--label <text>]
 *
 * The vault is changed by the run (a scratch note is created, renamed and
 * deleted; a person note renamed; a chat note added): measure on a fresh
 * copy from `scripts/perf/gen-vault.mjs`.
 */
import { _electron as electron } from '@playwright/test';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function parseArgs(argv) {
  const args = { vault: '', out: '', label: '' };
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    if (key === '--vault') args.vault = argv[++i];
    else if (key === '--out') args.out = argv[++i];
    else if (key === '--label') args.label = argv[++i];
    else throw new Error(`unknown argument ${key}`);
  }
  if (args.vault === '') throw new Error('--vault <dir> is required');
  return args;
}

const args = parseArgs(process.argv.slice(2));
const VAULT = path.resolve(args.vault);
const base = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-perf-'));
const userData = path.join(base, 'profile');
const home = path.join(base, 'home');
fs.mkdirSync(userData, { recursive: true });
fs.mkdirSync(home, { recursive: true });
fs.writeFileSync(
  path.join(userData, 'vault-config.json'),
  JSON.stringify({ version: 2, vaults: [{ id: 'v-main', name: 'perf', path: VAULT }], activeVaultId: 'v-main' }),
);
fs.writeFileSync(path.join(userData, 'app-config.json'), JSON.stringify({ plugins: { disabled: ['sample'] } }));

const env = {};
for (const [key, value] of Object.entries(process.env)) if (value !== undefined) env[key] = value;
delete env['ELECTRON_RUN_AS_NODE'];
Object.assign(env, {
  DREY_RENDERER_URL: '',
  DREY_SERVICE_TRAY: 'off',
  DREY_PERF_TRACE: '1',
  DREY_PERF_PROBE: 'perf-probe.md',
  USERPROFILE: home,
  HOME: home,
  GIT_AUTHOR_NAME: 'Perf',
  GIT_AUTHOR_EMAIL: 'perf@drey.invalid',
  GIT_COMMITTER_NAME: 'Perf',
  GIT_COMMITTER_EMAIL: 'perf@drey.invalid',
});

/** Periodic polls that run whatever the vault does (the Tickets plugin's readiness check every 5 s). */
const NOISE = new Set(['ipc plugin:tickets.deskReadiness']);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const round = (n) => Math.round(n);
const pct = (sorted, p) => (sorted.length === 0 ? 0 : sorted[Math.min(sorted.length - 1, Math.floor((sorted.length * p) / 100))]);

const result = { label: args.label, vault: VAULT, at: new Date().toISOString(), start: {}, steps: [] };

fs.writeFileSync(path.join(VAULT, 'perf-probe.md'), '# Probe\n\nA small note #probe\n');

const launchedAt = Date.now();
const app = await electron.launch({ args: [REPO_ROOT, `--user-data-dir=${userData}`], env, timeout: 120_000 });
const isMain = (p) => p.url().startsWith('app://');
let page = app.windows().find(isMain) ?? null;
while (page === null) {
  await app.waitForEvent('window', { predicate: isMain, timeout: 120_000 }).catch(() => undefined);
  page = app.windows().find(isMain) ?? null;
}

const mainNow = () => app.evaluate(() => globalThis.__dreyPerf.now());
const mainBusy = () => app.evaluate(() => globalThis.__dreyPerf.busy());

/** The renderer's probe: a small read every 100 ms, stamped; long tasks. */
async function startProbe() {
  await page.evaluate(() => {
    const w = window;
    if (w.__probe) return;
    const probe = { pings: [], long: [] };
    w.__probe = probe;
    try {
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) probe.long.push(e.duration);
      }).observe({ type: 'longtask', buffered: false });
    } catch {
      // no longtask support
    }
    const tick = async () => {
      const t0 = performance.now();
      try {
        await w.dreyApi.readVaultFile('perf-probe.md');
      } catch {
        // not there yet
      }
      probe.pings.push(performance.now() - t0);
      setTimeout(() => void tick(), 100);
    };
    void tick();
  });
}
async function takeProbe() {
  const r = await page.evaluate(() => {
    const probe = window.__probe;
    return { pings: probe.pings.splice(0), long: probe.long.splice(0) };
  });
  const pings = r.pings.sort((a, b) => a - b);
  return {
    pingCount: pings.length,
    pingP50Ms: round(pct(pings, 50)),
    pingP95Ms: round(pct(pings, 95)),
    pingMaxMs: round(pings[pings.length - 1] ?? 0),
    longTasks: r.long.length,
    longTaskMaxMs: round(Math.max(0, ...r.long)),
  };
}

/** Waits until the main process has been quiet and at least `minMs` have passed since `since` (wall clock). */
async function settle(since, minMs = 4000, maxMs = Number(process.env.PERF_SETTLE_MAX_MS ?? 900_000)) {
  while (Date.now() - since < maxMs) {
    if (Date.now() - since >= minMs && !(await mainBusy())) {
      await sleep(300);
      if (!(await mainBusy())) return;
    }
    await sleep(200);
  }
  const open = await app.evaluate(() => globalThis.__dreyPerf.openSpans());
  throw new Error(`main process never settled; open spans: ${JSON.stringify(open)}`);
}

/** The bursts that started at or after `fromMain` (main clock), merged per component and op. */
async function burstsSince(fromMain) {
  const bursts = await app.evaluate((_e, from) => globalThis.__dreyPerf.bursts.filter((b) => b.start >= from - 1), fromMain);
  const ops = new Map();
  let loopMax = 0;
  for (const b of bursts) {
    loopMax = Math.max(loopMax, b.loopMaxMs);
    for (const o of b.ops) {
      const key = `${o.component} ${o.op}`;
      const prev = ops.get(key);
      if (prev === undefined) ops.set(key, { ...o });
      else {
        prev.count += o.count;
        prev.firstStart = Math.min(prev.firstStart, o.firstStart);
        prev.lastEnd = Math.max(prev.lastEnd, o.lastEnd);
        prev.maxMs = Math.max(prev.maxMs, o.maxMs);
        prev.busyMs += o.busyMs;
      }
    }
  }
  // Work = first start to last end of every op but the periodic polls.
  const real = [...ops.values()].filter((o) => !NOISE.has(`${o.component} ${o.op}`));
  const workFirst = Math.min(...real.map((o) => o.firstStart));
  const workLast = Math.max(...real.map((o) => o.lastEnd));
  return {
    bursts: bursts.length,
    workMs: real.length === 0 ? 0 : round(workLast - workFirst),
    burstLoopMaxMs: round(loopMax),
    ops: [...ops.values()]
      .map((o) => ({
        what: `${o.component} ${o.op}`,
        count: o.count,
        wallMs: round(o.lastEnd - o.firstStart),
        maxMs: round(o.maxMs),
        fromStartMs: round(o.firstStart - fromMain),
      }))
      .sort((a, b) => b.wallMs - a.wallMs),
  };
}

async function step(name, action, minMs = 4000) {
  await settle(Date.now(), 0);
  await takeProbe();
  await app.evaluate(() => globalThis.__dreyPerf.resetLoop());
  const fromMain = await mainNow();
  const t0 = Date.now();
  const note = await action();
  const replyMs = Date.now() - t0;
  await settle(t0, minMs);
  const loop = await app.evaluate(() => globalThis.__dreyPerf.loop());
  const entry = {
    step: name,
    replyMs,
    ...(note !== undefined ? { note } : {}),
    loopMaxMs: round(loop.maxMs),
    loopP99Ms: round(loop.p99Ms),
    ...(await takeProbe()),
    ...(await burstsSince(fromMain)),
  };
  result.steps.push(entry);
  console.log(`${name}: reply ${replyMs} ms, work ${entry.workMs} ms, loop max ${entry.loopMaxMs} ms, read p95/max ${entry.pingP95Ms}/${entry.pingMaxMs} ms`);
  return entry;
}

const api = (fn, arg) => page.evaluate(fn, arg);

try {
  // -- Start ------------------------------------------------------------------
  const windowAt = Date.now() - launchedAt;
  await startProbe();
  await page.locator('app-files-panel .node').first().waitFor({ state: 'visible', timeout: 300_000 });
  const treeAt = Date.now() - launchedAt;
  let vocabAt = null;
  for (;;) {
    const n = await api(async () => ((await window.dreyApi.searchVocabulary()).entries ?? []).length).catch(() => 0);
    if (n > 0) {
      vocabAt = Date.now() - launchedAt;
      break;
    }
    if (Date.now() - launchedAt > 900_000) break;
    await sleep(250);
  }
  await settle(launchedAt, 0);
  const quietAt = Date.now() - launchedAt;
  const bootProbe = await takeProbe();
  const boot = await burstsSince(0);
  const log = fs.readFileSync(path.join(userData, 'logs', 'drey.log'), 'utf8');
  result.start = {
    windowMs: windowAt,
    treeVisibleMs: treeAt,
    vocabularyMs: vocabAt,
    quietMs: quietAt,
    ...bootProbe,
    ...boot,
    startupLines: log.split(/\r?\n/).filter((l) => l.includes('[startup]')),
  };
  console.log(`start: window ${windowAt} ms, tree ${treeAt} ms, vocabulary ${vocabAt} ms, quiet ${quietAt} ms, read p95/max ${bootProbe.pingP95Ms}/${bootProbe.pingMaxMs} ms`);

  // -- Changes ----------------------------------------------------------------
  const sample = await api(async () => {
    const files = await window.dreyApi.listVaultFiles();
    const out = [];
    const walk = (entries) => {
      for (const e of entries) {
        if (e.children) walk(e.children);
        else if (e.relativePath.endsWith('.md') && e.relativePath.includes('/meetings/')) out.push(e.relativePath);
      }
    };
    walk(files);
    return out[Math.floor(out.length / 2)];
  });

  await step('save (one note)', async () => {
    await api(async (p) => {
      const file = await window.dreyApi.readVaultFile(p);
      await window.dreyApi.saveNote({ path: p, body: `${file.content}\nOne more line #perf\n`, eol: '\n', baseModifiedMs: file.modifiedMs });
    }, sample);
    return sample;
  });

  await api(() => window.dreyApi.createVaultFile('perf-scratch/Scratch note.md'));
  await settle(Date.now(), 4000);

  await step('rename (preview + plain rename, no links)', async () => {
    const preview = await api(() =>
      window.dreyApi.previewVaultRename({ fromRel: 'perf-scratch/Scratch note.md', toRel: 'perf-scratch/Scratch renamed.md', fromVaultId: 'v-main', toVaultId: 'v-main', buffers: [] }),
    );
    await api(() => window.dreyApi.renameVaultEntry('perf-scratch/Scratch note.md', 'perf-scratch/Scratch renamed.md'));
    return `preview: ${preview.files.length} files`;
  });

  await step('rename with links (preview + rewrite)', async () => {
    const request = { fromRel: 'people/Grace Kim.md', toRel: 'people/Grace Kimura.md', fromVaultId: 'v-main', toVaultId: 'v-main', buffers: [] };
    const preview = await api((r) => window.dreyApi.previewVaultRename(r), request);
    await api((r) => window.dreyApi.renameVaultEntryWithLinks(r), request);
    return `rewrote ${preview.files.length} notes`;
  });

  await step('delete (one note)', async () => {
    await api(() => window.dreyApi.deleteVaultEntries(['perf-scratch/Scratch renamed.md']));
  });

  await step('chat write (new chat + one turn)', async () => {
    const r = await api(() => window.dreyApi.invokePlugin('assistant', 'chat:appendBuild', { path: null, ticket: 'T-0001' }));
    return r?.path;
  });

  await step('window focus', async () => {
    await api(() => window.dispatchEvent(new Event('focus')));
  });
} catch (error) {
  result.error = String(error?.stack ?? error);
  console.error(error);
} finally {
  const log = fs.existsSync(path.join(userData, 'logs', 'drey.log')) ? fs.readFileSync(path.join(userData, 'logs', 'drey.log'), 'utf8') : '';
  result.perfLines = log.split(/\r?\n/).filter((l) => l.includes('[perf]'));
  if (args.out !== '') fs.writeFileSync(args.out, JSON.stringify(result, null, 2));
  for (const name of ['service.lock', 'engine.lock']) {
    try {
      const lock = JSON.parse(fs.readFileSync(path.join(home, '.drey-engine', name), 'utf8'));
      // Only the service that answers with the lock's password: a dead one's number may be another program's.
      const answer = await fetch(`http://127.0.0.1:${lock.port}/health`, { headers: { Authorization: `Bearer ${lock.token}` } });
      if (answer.ok && typeof lock.pid === 'number') process.kill(lock.pid);
    } catch {
      // none
    }
  }
  await Promise.race([app.close().catch(() => undefined), sleep(15_000)]);
  try {
    app.process().kill();
  } catch {
    // gone
  }
  fs.rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
