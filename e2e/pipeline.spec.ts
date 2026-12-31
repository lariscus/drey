import type { Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import * as path from 'node:path';
import { openAssistant } from './fixtures/assistant-head';
import { expect, reloadApp, test as base } from './fixtures/drey';
import { arrangeDocks, sizeWindow } from './fixtures/fidelity-desk';
import { GhStandIn } from './fixtures/gh-stand-in';
import { ScriptedModel, type ModelRequest } from './fixtures/scripted-model';
import { workerPort } from './fixtures/worker-port';

/**
 * Pia looks at the build pipeline of a project and says by herself when a run is through, in the built app over a stand-in
 * for `gh`. With `DREY_BOARD_OUT=<folder>` the pictures are written.
 */
const OUT = process.env['DREY_BOARD_OUT'] ?? '';
const PORT = workerPort(28315);

const said = ({ messages }: ModelRequest): string => JSON.stringify(messages);
const model = new ScriptedModel([
  { name: 'title', when: { noTools: true }, reply: { content: 'The red pipeline' } },
  { name: 'through', when: { test: (request) => said(request).includes('The run he asked to be told about is over') }, reply: { content: '**Build #413 is through, and it is green.** All three jobs passed, *Unit tests* on Windows included. Your fix for the order of the beds worked.' } },
  { name: 'watched', when: { toolResult: /Watched from now on/ }, reply: { content: 'I will tell you here once Build #413 is through. Drey has to stay open for that.' } },
  { name: 'watch', when: { user: /through/, offers: 'git_pipeline_watch' }, reply: { toolCalls: [{ name: 'git_pipeline_watch', args: {} }] } },
  {
    name: 'why',
    when: { toolResult: /red now/ },
    reply: { content: 'The build of your last push failed in one of three jobs: **test (windows)**, step *Unit tests*.\n\nOne test is red, `sortBeds keeps the order of the rows`. It expected bed 2 before bed 10 and got them the other way round:\n\n> expected [ \'Bed 10\', \'Bed 2\' ] to deeply equal [ \'Bed 2\', \'Bed 10\' ]\n\n`src/beds.ts` sorts the names as text. Sorting them as numbers should fix it.' },
  },
  { name: 'runs', when: { toolResult: /git_pipeline reads the runs/ }, reply: { toolCalls: [{ name: 'git_pipeline', args: { look: 'runs' } }] } },
  { name: 'guide', when: { user: /red/ }, reply: { toolCalls: [{ name: 'guide_read', args: { id: 'pipeline' } }] } },
]);

const job = (databaseId: number, name: string, conclusion: string): object => ({
  databaseId, name, conclusion, status: conclusion === '' ? 'in_progress' : 'completed',
  steps: [{ name: 'Set up job', number: 1, status: 'completed', conclusion: 'success', startedAt: '2026-12-31T10:00:00Z', completedAt: '2026-12-31T10:01:00Z' }, { name: 'Unit tests', number: 2, status: conclusion === '' ? 'in_progress' : 'completed', conclusion, startedAt: '2026-12-31T10:01:00Z', completedAt: '2026-12-31T10:04:58Z' }],
});
const run = (number: number, displayTitle: string, conclusion: string): object => ({
  attempt: 1, conclusion, databaseId: 20_481_006_000 + number, displayTitle, headBranch: 'main', headSha: '5f0c1d2e3a4b', number, startedAt: '2026-12-31T10:00:00Z', status: conclusion === '' ? 'in_progress' : 'completed',
  updatedAt: '2026-12-31T10:05:00Z', url: `https://github.com/alder/garden-app/actions/runs/${20_481_006_000 + number}`, workflowName: 'Build',
  jobs: [job(71, 'test (windows)', conclusion), job(72, 'test (linux)', conclusion === 'failure' ? 'success' : conclusion), job(73, 'lint', 'success')],
});
const RED = run(412, 'Sort the beds by name', 'failure');
const LOG = ['npm test', 'FAIL src/beds.spec.ts > sortBeds keeps the order of the rows', "AssertionError: expected [ 'Bed 10', 'Bed 2' ] to deeply equal [ 'Bed 2', 'Bed 10' ]", '##[error]Process completed with exit code 1.', 'Post job cleanup.'].map((line) => `2026-12-31T10:04:58.1234567Z ${line}\n`).join('');

const test = base.extend<{ github: GhStandIn }>({
  github: async ({}, use, testInfo) => use(new GhStandIn(testInfo.outputPath('github'))),
  launchEnv: async ({ github }, use) => use(github.install()),
});
test.use({
  seedVault: { ...GhStandIn.seed(), 'README.md': '# Garden app\n\nWhich bed gets which plant.\n', 'src/beds.ts': 'export const sortBeds = (names: string[]): string[] => [...names].sort();\n', '.github/workflows/build.yml': 'name: Build\non: push\n' },
  appConfig: { appearance: { theme: 'light' }, llm: { enabled: true, provider: 'openai-compat', baseUrl: `http://127.0.0.1:${PORT}/v1`, apiKey: null, model: 'scripted-model' } },
});
test.beforeAll(() => model.start(PORT));
test.afterAll(() => model.stop());

async function ask(page: Page, words: string): Promise<void> {
  await page.locator('.assistant-panel .assistant-composer .composer-input .cm-content').first().click();
  await page.keyboard.type(words);
  await page.keyboard.press('Enter');
}

async function shot(page: Page, name: string): Promise<void> {
  if (OUT !== '') {
    await page.screenshot({ path: path.join(OUT, `${name}.png`), animations: 'disabled' });
  }
}

test('she says why the pipeline is red, and by herself when the next run is through', async ({ page, electronApp, vaultDir, github }) => {
  test.setTimeout(120_000);
  const git = (...args: string[]): string => execFileSync('git', args, { cwd: vaultDir, encoding: 'utf8', windowsHide: true });
  git('init', '-b', 'main');
  git('remote', 'add', 'origin', 'https://github.com/alder/garden-app.git');
  github.says({ runs: [RED], logs: { 71: LOG } });
  // The minute between two looks passes at once.
  await electronApp.evaluate(() => {
    const real = globalThis.setTimeout;
    globalThis.setTimeout = ((work: () => void, ms?: number, ...rest: unknown[]) => real(work, ms === 60_000 ? 300 : ms, ...rest)) as typeof setTimeout;
  });
  await sizeWindow(electronApp);
  await arrangeDocks(page, { left: ['Files'], shown: ['assistant'], collapsed: [], flexes: {} });
  await reloadApp(page);
  await page.evaluate(() => {
    const told: string[] = [];
    Object.assign(window, { told, Notification: class { static permission = 'granted'; onclick = null; constructor(title: string) { told.push(title); } } });
  });
  await openAssistant(page);
  const thread = page.locator('.assistant-panel .assistant-thread').first();

  await page.locator('.assistant-panel .composer-meta button[aria-label^="Web: off"]').click();
  await ask(page, 'Why is the pipeline red?');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Look at the build pipeline', { timeout: 30_000 });
  expect(github.calls()).toEqual([]);
  await shot(page, 'asked-before-the-first-look');
  await dialog.getByRole('button', { name: 'Always allow' }).click();
  await expect(thread).toContainText('One test is red', { timeout: 30_000 });
  const read = model.answersOf('why')[0]!;
  expect(said(read)).toContain('to deeply equal');
  expect(said(read)).not.toContain('Post job cleanup');
  expect(github.calls()).toEqual(['run list', 'run view', 'run view']);
  await shot(page, 'why-it-is-red');

  github.says({ runs: [run(413, 'Sort the beds by number', ''), RED], logs: { 71: LOG } });
  await ask(page, 'I pushed a fix. Tell me when it is through.');
  await dialog.getByRole('button', { name: 'Always allow' }).click({ timeout: 30_000 });
  const row = thread.locator('.ability-thing', { hasText: 'Build #413 on main' }).first();
  await expect(row).toContainText('Watched while Drey is open', { timeout: 30_000 });
  await shot(page, 'watched');
  github.says({ runs: [run(413, 'Sort the beds by number', 'success'), RED] });
  await expect(thread).toContainText('it is green', { timeout: 60_000 });
  await expect(thread).toContainText('Build #413 on main has passed.');
  await expect(row).toContainText('Passed');
  expect(await page.evaluate(() => (window as unknown as { told: string[] }).told)).toEqual(['Build #413 on main has passed.']);
  await shot(page, 'the-run-is-through');
});
