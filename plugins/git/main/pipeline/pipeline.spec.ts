import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AbilityAnswer, AbilityCall, AbilityRequest, PluginAbility } from '../../../../shared/plugin-api';
import { GhProgram, ghEnv, ghFailure } from './gh-program';
import { GitHubHost } from './github-host';
import { PipelineAbility } from './pipeline-ability';
import type { PipelineRepo } from './pipeline-asked';
import { RunWatches, type RunWatch } from './run-watches';
import { endOfSteps, partOfLog, stepLogs } from './step-logs';

/** The pipeline as Pia reads and watches it, over a stand-in for `gh` that answers in the real program's form. */

const STAND_IN = resolve(__dirname, '../../../../test-support/gh-stand-in.cjs');

let folder: string;
let state: string;
let watches: RunWatches;
let ability: PluginAbility;
let kept: readonly RunWatch[];
let over: string[];
let repos: PipelineRepo[];

const step = (name: string, conclusion: string, from: string, to: string): object => ({ name, number: 1, status: 'completed', conclusion, startedAt: `2026-12-31T10:${from}Z`, completedAt: `2026-12-31T10:${to}Z` });
const job = (databaseId: number, name: string, conclusion: string, failed?: string): object => ({
  databaseId, name, conclusion, status: conclusion === '' ? 'in_progress' : 'completed',
  steps: [step('Set up job', 'success', '00:00', '01:00'), ...(failed === undefined ? [] : [step(failed, 'failure', '01:00', '03:01'), step('Post Checkout', 'success', '03:01', '03:02')])],
});
const run = (databaseId: number, over: Readonly<Record<string, unknown>> = {}): Record<string, unknown> => ({
  attempt: 1, conclusion: 'success', databaseId, displayTitle: 'Sort the beds', headBranch: 'main', headSha: '5f0c1d2e3a4b', number: databaseId - 9000, startedAt: '2026-12-31T10:00:00Z', status: 'completed',
  updatedAt: '2026-12-31T10:05:00Z', url: `https://github.com/alder/garden-app/actions/runs/${databaseId}`, workflowName: 'Build', jobs: [job(1, 'lint', 'success')], ...over,
});
const RED = run(9412, { conclusion: 'failure', jobs: [job(71, 'test', 'failure', 'Unit tests'), job(72, 'lint', 'success')] });
const OPEN = run(9413, { status: 'in_progress', conclusion: '', jobs: [job(73, 'test', '')] });
const at = (time: string, ...lines: string[]): string => lines.map((line) => `2026-12-31T10:${time}00000Z ${line}\n`).join('');
const many = (count: number, word: string): string[] => Array.from({ length: count }, (_, no) => `${word} ${no + 1}`);
const CLEANUP = at('03:01.95', 'Post job cleanup.', ...many(80, 'tidy'));
const LOG = { 71: `${at('00:30.00', 'Fetching the code')}${at('03:00.12', '\u001b[31mFAIL\u001b[0m beds.spec.ts')}${at('03:01.90', '##[error]Process completed with exit code 1.')}${CLEANUP}` };

const says = (given: object): void => writeFileSync(state, JSON.stringify(given));
const calls = (): string[][] => {
  try {
    return readFileSync(`${state}.calls`, 'utf8').trim().split('\n').map((line) => JSON.parse(line) as string[]);
  } catch {
    return [];
  }
};
const request: AbilityRequest = { workspaceId: 'w', vaultIds: ['garden'], mayReadPrivate: false, signal: new AbortController().signal };
const call: AbilityCall = { ...request, id: 'c', from: 'chat', foreign: [] };
const ask = async (name: string, args: Record<string, unknown>): Promise<AbilityAnswer> => (await ability.tools!.find((tool) => tool.name === name)!.run(args, call)) as AbilityAnswer;

function begin(everyMs: number): void {
  const host = new GitHubHost(new GhProgram({ file: process.execPath, first: [STAND_IN] }));
  watches = new RunWatches({ host, load: async () => kept, save: async (all) => void (kept = JSON.parse(JSON.stringify(all)) as RunWatch[]), changed: () => undefined, over: ({ id }) => over.push(id), log: () => undefined, everyMs });
  ability = new PipelineAbility({ host, watches, repos: async (ids) => repos.filter(({ vaultId }) => ids.includes(vaultId)), text: (key) => key, openPage: () => undefined, onChange: () => () => undefined }).ability('Git');
  watches.resume();
}

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'drey-pipeline-'));
  state = join(folder, 'github.json');
  vi.stubEnv('GH_STAND_IN', state);
  kept = [];
  over = [];
  repos = [{ vaultId: 'garden', name: 'garden-app', root: folder, subPath: '' }];
  begin(5);
});
afterEach(async () => {
  watches.dispose();
  await watches.idle();
  vi.unstubAllEnvs();
  rmSync(folder, { recursive: true, force: true });
});

describe('what a model may give', () => {
  it.each([
    ['git_pipeline', { look: 'run' }],
    ['git_pipeline', { look: 'run', run: '9412 --web' }],
    ['git_pipeline', { look: 'run', run: -1 }],
    ['git_pipeline', { look: 'run', run: 1.5 }],
    ['git_pipeline', { look: 'log', run: 9412, job: '--log' }],
    ['git_pipeline', { look: 'log', job: 71 }],
    ['git_pipeline', { look: 'log', run: 9412, job: 71, part: 0 }],
    ['git_pipeline', { look: 'runs', branch: '--repo=other/one' }],
    ['git_pipeline', { look: 'runs', branch: 'main other' }],
    ['git_pipeline', { look: 'runs', repository: '../elsewhere' }],
    ['git_pipeline', { look: 'cancel', run: 9412 }],
    ['git_pipeline_watch', { run: '9412' }],
  ])('%s %j reaches no program', async (name, args) => {
    says({ runs: [RED] });
    expect(await ask(name, args)).toMatchObject({ isError: true, foreign: [] });
    expect(calls()).toEqual([]);
  });

  it('a repository of another workspace is not there, and of several one is named', async () => {
    says({ runs: [] });
    repos = [{ ...repos[0]!, vaultId: 'other' }];
    expect((await ask('git_pipeline', { look: 'runs' })).text).toContain('No folder this chat reaches');
    repos = [{ vaultId: 'garden', name: 'app', root: folder, subPath: 'app' }, { vaultId: 'garden', name: 'site', root: folder, subPath: 'site' }];
    expect((await ask('git_pipeline', { look: 'runs' })).text).toBe('Give `repository`, one of: "app", "site".');
    expect(await ask('git_pipeline', { look: 'runs', repository: 'Site', branch: 'feature/beds' })).toMatchObject({ files: [{ vaultId: 'garden', path: 'site/.github/workflows', of: 'name' }], foreign: ['GitHub'] });
    expect(calls()).toEqual([['run', 'list', '--limit=20', expect.stringMatching(/^--json=/), '--branch=feature/beds']]);
  });
});

describe('a look', () => {
  it('names the newest red run with its failed step and the end of its log', async () => {
    says({ runs: [OPEN, RED], logs: LOG });
    const { text, brief } = await ask('git_pipeline', { look: 'runs' });
    expect(brief).toBe('Build #412');
    expect(text).toContain('run 9413: Build #413 on main, in_progress.');
    expect(text).toContain('- job 71 "test": failure in "Unit tests"');
    expect(text).toContain('Step "Unit tests", whole:\nFAIL beds.spec.ts\n##[error]Process completed with exit code 1.');
  });

  it('a red run that a later one made good is not red now', async () => {
    says({ runs: [run(9414), RED, run(9400, { headBranch: 'beds', conclusion: 'cancelled' })] });
    expect((await ask('git_pipeline', { look: 'runs' })).text).not.toContain('red now');
  });

  // The tests ran as two programs: what the first says of its red one stands far above the end of the step.
  const LONG = `${at('00:59.50', ...many(300, 'compiled'))}${at('02:00.00', ...many(150, 'green'), '\u001b[41m FAIL \u001b[0m beds.spec.ts > keeps the rows', 'AssertionError: expected 10 to be 2', ...many(30, 'compared'))}${at('02:10.00', '##[error]AssertionError: expected 10 to be 2')}\n- Expected\n${at('02:50.00', ...many(200, 'other'))}${at('03:01.90', '##[error]Process completed with exit code 1.')}${CLEANUP}`;

  it('names the failed test and its message where gh gives the whole job and no step', async () => {
    says({ runs: [RED], logs: { 71: LONG } });
    const { text } = await ask('git_pipeline', { look: 'run', run: 9412 });
    expect(text).toContain('Step "Unit tests", 120 of 386 lines:\ngreen 124\n');
    expect(text).toContain('\n FAIL  beds.spec.ts > keeps the rows\nAssertionError: expected 10 to be 2\n');
    expect(text).toMatch(/\n\[143 lines left out\]\nother 142\n[^]*other 200\n##\[error\]Process completed with exit code 1\.$/);
  });

  it('pages over that step alone', async () => {
    says({ runs: [RED], logs: { 71: LONG } });
    const part = async (no: number): Promise<string> => (await ask('git_pipeline', { look: 'log', run: 9412, job: 71, part: no })).text;
    expect(await part(1)).toMatch(/^Lines 187 to 386 of 386; [^]*exit code 1\.$/);
    expect(await part(2)).toMatch(/^Lines 1 to 186 of 386:\n\[step "Unit tests"\]\ngreen 1\n[^]*\n- Expected\nother 1$/);
    expect(await ask('git_pipeline', { look: 'log', run: 9412, job: 99 })).toMatchObject({ isError: true, text: 'Run 9412 has no job 99: look "run" lists its jobs.' });
  });

  it('a log that is gone leaves the rest of the run', async () => {
    says({ runs: [RED] });
    expect((await ask('git_pipeline', { look: 'run', run: 9412 })).text).toMatch(/failure in "Unit tests"[^]*It could not be read/);
  });

  it('says which version is out', async () => {
    says({ releases: [{ tagName: 'v1.3.0', name: 'v1.3.0', publishedAt: '0001-01-01T00:00:00Z', isDraft: true, isPrerelease: false, isLatest: false }, { tagName: 'v1.2.0', name: 'Beds', publishedAt: '2026-12-30T09:00:00Z', isDraft: false, isPrerelease: false, isLatest: true }] });
    expect((await ask('git_pipeline', { look: 'releases' })).text).toContain('- v1.3.0: a draft, not out yet\n- v1.2.0 "Beds": published 2026-12-30T09:00:00Z, the latest');
  });
});

describe('the lines of a log', () => {
  const logs = stepLogs(Array.from({ length: 450 }, (_, at) => `test\t${at < 50 ? 'Build' : 'Unit tests'}\t2026-12-31T10:00:00.0000000Z line ${at + 1}`).join('\n'), []);

  it('shows the end of each step first', () => {
    const text = endOfSteps(logs);
    expect(text).toContain('Step "Build", whole:\nline 1\n');
    expect(text).toContain('Step "Unit tests", 60 of 400 lines:\nline 391\n');
  });

  it('without names and times ends with the last error', () => {
    const lines = ['no', '##[error]first', '##[error]last', 'tidy'].map((line) => `test\tUNKNOWN STEP\t2026-12-31T10:00:00.0000000Z ${line}`).join('\n');
    expect(stepLogs(lines, [{ name: 'Unit tests', startedAt: '', endedAt: '' }])).toEqual([{ step: 'Unit tests', lines: ['no', '##[error]first', '##[error]last'] }]);
  });

  it('goes back part by part, without a gap and with an end', () => {
    expect(partOfLog(logs, 1)).toMatch(/^Lines 251 to 450 of 450; what stands before them is part 2:\n\[step "Unit tests"\]\nline 251\n/);
    expect(partOfLog(logs, 3)).toMatch(/^Lines 1 to 50 of 450:\n\[step "Build"\]\nline 1\n[^]*line 50$/);
    expect(partOfLog(logs, 4)).toBe('The log has 450 lines, and part 3 was its beginning.');
  });
});

describe('gh itself', () => {
  it.each([
    ['ENOENT', '', 'setup', 'install GitHub CLI'],
    [4, 'To get started with GitHub CLI, please run:  gh auth login', 'setup', 'gh auth login'],
    [1, 'HTTP 401: Bad credentials (https://api.github.com/)', 'setup', 'gh auth login'],
    [1, 'none of the git remotes configured for this repository point to a known GitHub host.', 'setup', 'no remote on a GitHub'],
    [1, 'failed to get run: HTTP 404: Not Found', 'gone', 'does not have this'],
    [1, 'error connecting to api.github.com', 'failed', 'error connecting'],
  ])('ended with %s, "%s": %s', (code, stderr, kind, words) => {
    const error = ghFailure(code, stderr);
    expect([error.kind, error.message]).toEqual([kind, expect.stringContaining(words)]);
  });

  it('is not pointed at another repository by his environment, and prints no traffic', () => {
    expect(Object.keys(ghEnv({ GH_REPO: 'a/b', Gh_Debug: 'api', PATH: 'x' }))).toEqual(['PATH', 'GH_PROMPT_DISABLED', 'GH_NO_UPDATE_NOTIFIER', 'GH_TELEMETRY', 'NO_COLOR']);
  });
});

describe('a watch', () => {
  const news = async (): Promise<unknown> => ability.things!.news!(request);
  const outcome = async (id: string): Promise<string | undefined> => ((await ability.things!.outcome!(id, request)) as { text: string } | null)?.text;

  it('ends with its run, tells once, and looks no more', async () => {
    says({ runs: [OPEN, RED], logs: LOG });
    const { reports } = await ask('git_pipeline_watch', {});
    const [id] = reports!;
    await vi.waitFor(() => expect(calls().length).toBeGreaterThan(2));
    expect([await news(), await outcome(id!), over]).toEqual([[], undefined, []]);
    says({ runs: [{ ...RED, databaseId: 9413 }], logs: LOG });
    await vi.waitFor(() => expect(over).toEqual([id]));
    expect(await outcome(id!)).toMatch(/is over\.\nrun 9413[^]*FAIL beds\.spec\.ts/);
    expect(await news()).toMatchObject([{ id, why: 'done', key: 'over-1' }]);
    const looks = calls().length;
    await new Promise((done) => setTimeout(done, 100));
    expect([calls().length, over.length]).toEqual([looks, 1]);
  });

  it('goes on after a restart, also over a time without network', async () => {
    says({ runs: [OPEN] });
    const [id] = (await ask('git_pipeline_watch', { run: 9413 })).reports!;
    watches.dispose();
    await watches.idle();
    says({ fails: { code: 1, message: 'error connecting to api.github.com' } });
    begin(5);
    expect(await news()).toBeNull();
    await vi.waitFor(() => expect(watches.isUnreached(id!)).toBe(true));
    says({ runs: [run(9413)] });
    await vi.waitFor(() => expect(over).toEqual([id]));
    expect(await news()).toMatchObject([{ id, why: 'done' }]);
  });

  it('ends where gh lost its login, and says so', async () => {
    says({ runs: [OPEN] });
    const [id] = (await ask('git_pipeline_watch', {})).reports!;
    says({ fails: { code: 4, message: 'To get started with GitHub CLI, please run:  gh auth login' } });
    await vi.waitFor(() => expect(over).toEqual([id]));
    expect(await news()).toMatchObject([{ id, why: 'broken' }]);
    expect(await outcome(id!)).toContain('gh auth login');
  });

  it('ends when he stops it, without news', async () => {
    says({ runs: [OPEN] });
    const [id] = (await ask('git_pipeline_watch', {})).reports!;
    expect((await ask('git_pipeline_unwatch', { run: 9413 })).text).toBe('No longer watched: run 9413.');
    says({ runs: [run(9413)] });
    await new Promise((done) => setTimeout(done, 100));
    expect([over, await news(), await outcome(id!)]).toEqual([[], [], expect.stringContaining('stopped the watch')]);
    await watches.idle();
    expect(kept).toMatchObject([{ id, end: { why: 'stopped' } }]);
  });

  it('does not begin on a run that is over', async () => {
    says({ runs: [run(9413)] });
    expect(await ask('git_pipeline_watch', { run: 9413 })).not.toHaveProperty('reports');
    expect((await ask('git_pipeline_watch', {})).text).toContain('No run is at work');
    expect(watches.open(['garden'])).toEqual([]);
  });
});
