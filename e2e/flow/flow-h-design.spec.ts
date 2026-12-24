import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, expect, type Page, reloadApp } from '../fixtures/drey';
import { openAssistant } from '../fixtures/assistant-head';
import { ScriptedModel, lastOf, systemOf, type ModelRequest } from '../fixtures/scripted-model';
import { workerPort } from '../fixtures/worker-port';


/**
 * The design phase of the full-flow suite (flow consistency review 2026-12-02, stage 1, package 3): the
 * owner works on a concept with the Assistant in the concept's chat, on an install WITHOUT the tickets plugin. The
 * real app and real git; only the model is scripted.
 *
 * 1. The message names the open concept, which is too long to ride along, and the Assistant reads it with `vault_read` as the tab shows it, a line
 *    that is not saved yet included. req-674: the owner edits it between two turns, and the next call carries what
 *    changed as a section diff before the document's name.
 * 2. req-675: the Assistant's edit to the open concept arrives as a tracked change (a suggestion in its sidecar);
 *    the note on disk keeps the owner's text.
 * 3. req-611: the Assistant answers a question about the work repository with a repository tool (`repo_grep`),
 *    read-only, its result an untrusted repo block.
 */

const PORT = workerPort(41917);
const NOTE = 'concepts/nuts.md';
const UNIQUE = 'A squirrel stores nuts in holes in the treetops.';
/** Makes the concept too long to ride along. */
const LEVELS = Array.from({ length: 70 }, (_, i) => `- Tree ${i + 1}: the branches are ${10 + i} pixels thinner than the player expects, so a jump needs a run-up.`);
const CONCEPT = ['# Nuts', '', UNIQUE, '', '## Goals', '', 'One level.', '', '## Trees', '', ...LEVELS, '', '## Controls', '', 'Arrow keys move the basket.', ''].join('\n');
/** Rides along with its text. */
const SHORT = 'concepts/basket.md';
const SHORT_TEXT = 'The basket is woven from willow.';
const UNSAVED_LINE = 'The basket holds five nuts.';
const OWNER_LINE = 'Space collects the nut.';

const model = new ScriptedModel([
  // A chat title (no tools).
  { name: 'title', when: { noTools: true }, reply: { content: 'Nuts concept' } },
  // Turn 3: a question about the code — the Assistant searches the repository, then answers from the hit.
  { name: 'grep', when: { offers: 'repo_grep', user: /how fast/i, test: (r) => r.messages.at(-1)?.role === 'user' }, reply: { toolCalls: [{ name: 'repo_grep', args: { query: 'NUT_SPEED' } }] } },
  { name: 'grep-answer', when: { afterTool: 'repo_grep' }, reply: { content: 'The nut flies at speed 3 — NUT_SPEED in src/nuts.ts, line 1.' } },
  // Turn 2: an instruction to change the concept — the Assistant edits it with vault_edit.
  { name: 'edit', when: { offers: 'vault_edit', user: /three levels/i, test: (r) => r.messages.at(-1)?.role === 'user' }, reply: { toolCalls: [{ name: 'vault_edit', args: { path: NOTE, edits: [{ old_text: 'One level.', new_text: 'Three levels.' }], why: 'Three levels, as you asked.' } }] } },
  { name: 'edit-answer', when: { afterTool: 'vault_edit' }, reply: { content: 'I changed the goal to three levels.' } },
  // Turn 4 (notes only): "implement this concept" is a question like any other, for nothing here takes orders.
  { name: 'implement', when: { user: /setze das konzept um/i, test: (r) => r.messages.at(-1)?.role === 'user' }, reply: { content: 'I can work on the note, and nothing here builds it.' } },
  // The short note: its text is in the message, so the answer needs no tool.
  { name: 'short', when: { user: /what is the basket made of/i }, reply: { content: 'Of willow, says the note.' } },
  // Turn 1: a plain question; the message only names the concept, so the Assistant reads it.
  { name: 'read', when: { offers: 'vault_read', user: /what do you think/i, test: (r) => r.messages.at(-1)?.role === 'user' }, reply: { toolCalls: [{ name: 'vault_read', args: { path: NOTE } }] } },
  { name: 'first', when: { afterTool: 'vault_read' }, reply: { content: 'The goal is clear; the controls need a launch key.' } },
]);

let repoDir = '';

test.beforeAll(async () => {
  await model.start(PORT);
  repoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-design-repo-'));
  const git = (...args: string[]): string =>
    execFileSync('git', ['-c', 'core.autocrlf=false', '-c', 'commit.gpgsign=false', '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', ...args], { cwd: repoDir, encoding: 'utf8', windowsHide: true });
  git('init', '-q', '-b', 'main');
  fs.mkdirSync(path.join(repoDir, 'src'));
  fs.writeFileSync(path.join(repoDir, 'src', 'nuts.ts'), 'export const NUT_SPEED = 3;\n');
  fs.writeFileSync(path.join(repoDir, '.env'), 'NUT_SPEED_SECRET=do-not-read\n');
  git('add', 'src');
  git('commit', '-q', '-m', 'The nut and its speed');
});

test.afterAll(async () => {
  await model.stop();
  fs.rmSync(repoDir, { recursive: true, force: true });
});

test.use({
  seedVault: { 'readme.md': '# Notes\n' },
  appConfig: {
    // Notes only: the Assistant runs without the tickets plugin (owner, 2026-12-02).
    plugins: { disabled: ['sample', 'tickets', 'templates', 'browser', 'drawio', 'ocr'] },
    spellcheck: { enabled: false },
    llm: { enabled: true, provider: 'openai-compat', baseUrl: `http://127.0.0.1:${PORT}/v1`, apiKey: null, model: 'scripted-model' },
  },
});

/** The calls the Assistant made for the owner's turns (not titles), in order. */
const turns = (): ModelRequest[] => model.requests.filter((r) => r.tools.length > 0);

async function openNote(page: Page, name = 'nuts', text = 'One level.'): Promise<void> {
  await expect(async () => {
    await page.keyboard.press('Control+P');
    await page.locator('.palette input').fill(name);
    await expect(page.locator('.palette')).toContainText(name, { timeout: 2_000 });
    await page.keyboard.press('Enter');
    await expect(page.locator('app-editor .cm-content')).toContainText(text, { timeout: 5_000 });
  }).toPass({ timeout: 60_000 });
}

async function ask(page: Page, question: string): Promise<void> {
  const panel = page.locator('app-panel-frame', { has: page.locator('.assistant-panel') });
  await panel.locator('.assistant-composer .composer-input .cm-content').click();
  await page.keyboard.type(question);
  await page.keyboard.press('Enter');
}

test('design phase: the Assistant reads the open concept, gets the diff of the owner\'s edit, edits as a tracked change, and reads the code', async ({ page }) => {
  test.setTimeout(240_000);

  // A workspace with the work repository, the concept in its main folder.
  const made = (await page.evaluate((repo) => window.dreyApi.createWorkspace({ name: 'Design', folders: [repo], readOnlyFolders: [] }), repoDir)) as { ok: boolean; id?: string; error?: string };
  expect(made, JSON.stringify(made)).toMatchObject({ ok: true });
  // ADR-0141: a folder on no list is read like Allow; this flow sets Allow anyway, so it does not lean on that default.
  await page.evaluate((id) => window.dreyApi.updateWorkspace(id, { piaChange: { op: 'default', state: 'open' } }), made.id ?? '');
  const state = await page.evaluate(() => window.dreyApi.getWorkspaces());
  const ws = state.workspaces.find((w) => w.id === made.id);
  expect(ws).toBeDefined();
  const notePath = path.join(ws!.mainFolder, ...NOTE.split('/'));
  fs.mkdirSync(path.dirname(notePath), { recursive: true });
  fs.writeFileSync(notePath, CONCEPT);
  fs.writeFileSync(path.join(ws!.mainFolder, ...SHORT.split('/')), `# Basket\n\n${SHORT_TEXT}\n`);
  await page.evaluate((id) => window.dreyApi.switchWorkspace(id), made.id ?? '');
  await reloadApp(page);

  await openNote(page);
  await openAssistant(page);
  const thread = page.locator('.assistant-panel .assistant-thread').first();

  // Turn 1: a question: the call names the document, and the tool gives the tab's text, not the older file's.
  await page.locator('app-editor .cm-content').click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type(`${UNSAVED_LINE}\n`);
  await ask(page, 'What do you think of this concept?');
  await expect(thread).toContainText('the controls need a launch key', { timeout: 30_000 });
  const asked = lastOf(turns()[0]!, 'user');
  expect(asked).toMatch(/DOCUMENT \(concepts\/nuts\.md\): \[named only: Markdown note, \d+ lines, \d+ characters, with changes that are not saved yet\]/);
  expect(asked).not.toContain(UNIQUE);
  const read = lastOf(model.answersOf('first')[0]!, 'tool');
  expect(read).toContain(UNIQUE);
  expect(read).toContain(UNSAVED_LINE);
  expect(fs.readFileSync(notePath, 'utf8')).not.toContain(UNSAVED_LINE);

  // The owner adds a line under Controls and saves.
  await page.locator('app-editor .cm-content').click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type(OWNER_LINE);
  await page.keyboard.press('Control+S');
  await expect.poll(() => fs.readFileSync(notePath, 'utf8'), { timeout: 15_000 }).toContain(OWNER_LINE);

  // Turn 2: req-674: the diff of his change since that read, before the document's name; no message holds its text.
  await ask(page, 'Make the goal three levels.');
  await expect(thread).toContainText('I changed the goal to three levels.', { timeout: 30_000 });
  const second = model.answersOf('edit')[0]!;
  const message = lastOf(second, 'user');
  expect(message).toContain(`CHANGES SINCE YOUR LAST TURN (${NOTE})`);
  expect(message).toContain('## Controls — changed');
  expect(message).toContain(`+${OWNER_LINE}`);
  expect(message).not.toContain(`+${UNSAVED_LINE}`);
  expect(message.indexOf('CHANGES SINCE')).toBeLessThan(message.indexOf(`DOCUMENT (${NOTE}):`));
  const copies = second.messages.filter((m) => typeof m.content === 'string' && m.content.includes(UNIQUE));
  expect(copies.map((m) => m.role)).toEqual(['tool']);

  // req-675: her edit is a tracked change in the sidecar; the note on disk keeps the owner's text.
  const sidecar = `${notePath}.review.yaml`;
  await expect.poll(() => (fs.existsSync(sidecar) ? fs.readFileSync(sidecar, 'utf8') : ''), { timeout: 15_000 }).toContain('type: suggestion');
  expect(fs.readFileSync(sidecar, 'utf8')).toMatch(/x_drey_proposed: "?Three/);
  expect(fs.readFileSync(notePath, 'utf8')).toContain('One level.');
  expect(fs.readFileSync(notePath, 'utf8')).not.toContain('Three levels.');

  // Turn 3: req-611 — a question about the work repository, answered with repo_grep.
  await ask(page, 'How fast does the nut fly in the code?');
  await expect(thread).toContainText('NUT_SPEED in src/nuts.ts', { timeout: 30_000 });
  const grepCall = model.answersOf('grep')[0]!;
  expect(grepCall.tools).toEqual(expect.arrayContaining(['repo_list', 'repo_grep', 'repo_read', 'git_log']));
  expect(systemOf(grepCall)).toContain('- repo_list, repo_grep, repo_read, git_log — read the code repositories of the open workspace');
  const result = lastOf(model.answersOf('grep-answer')[0]!, 'tool');
  expect(result).toContain('<untrusted source="repo"');
  expect(result).toContain('src/nuts.ts:1: export const NUT_SPEED = 3;');
  expect(result).not.toContain('do-not-read');
  // Turn 4: without Crew the Assistant is offered no crew tool, says nothing of tickets or of a service, and starts no build.
  await ask(page, 'setze das konzept um');
  await expect(thread).toContainText('nothing here builds it', { timeout: 30_000 });
  const order = model.answersOf('implement')[0]!;
  expect(order.tools).toContain('vault_edit');
  expect(order.tools).not.toContain('crew_request');
  expect(order.tools).not.toContain('build');
  expect(systemOf(order)).not.toContain('belong to the crew');
  await expect(thread).not.toContainText('Drey Service');
  await expect(page.locator('.assistant-panel .build-line')).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath('design-phase.png') });

  // A short note rides along: one call, with its text and without a read.
  await openNote(page, 'basket', SHORT_TEXT);
  await ask(page, 'What is the basket made of?');
  await expect(page.locator('.assistant-panel .assistant-thread').first()).toContainText('Of willow', { timeout: 30_000 });
  expect(lastOf(model.answersOf('short')[0]!, 'user')).toMatch(/DOCUMENT \(concepts\/basket\.md\):\n[^]*woven from willow/);
});
