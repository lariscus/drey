import fs from 'node:fs';
import path from 'node:path';
import { test, expect, type Locator, type Page, reloadApp } from './fixtures/drey';
import { showDockPanel } from './fixtures/dock-panel';
import { arrangeDocks } from './fixtures/fidelity-desk';
import { ScriptedModel, lastOf, type ScriptedRule } from './fixtures/scripted-model';
import { viewSwitcher } from './fixtures/view-switcher';
import { workerPort } from './fixtures/worker-port';

/**
 * A report in the built app: the scripted model hands one over with `file_report`, a small card asks where it goes, and
 * the note is written after the click. Nothing is in the vault before; a name that exists gets the report as a section at
 * the note's end. A long answer shows *Save as note*, which opens the same question without a model.
 *
 * With `DREY_BOARD_OUT=<folder>` the dark shots are written.
 */
const PORT = workerPort(Number(process.env['REPORT_FILING_PORT'] ?? 4823));
const OUT = process.env['DREY_BOARD_OUT'] ?? '';

const pad = (n: number): string => String(n).padStart(2, '0');
const now = new Date();
const DAY = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
const CHAT_PATH = `chats/2026/12/${DAY}-local-models.md`;

const part = (heading: string): string => `## ${heading}\n\n${'A squirrel that plans its winter store needs a model that fits beside the game. '.repeat(16)}\n`;
const LONG = `${part('What fits into 12 GB')}\n${part('Speed')}\n${part('Which to try first')}`;
const REPORT = '# Local models for 12 GB\n\n#topic/ai\n\n## In short\n\nA model of 14B in four bits fits.\n\n## Speed\n\nMeasure it on your own card.';
const SHORT = 'A model of 14B in four bits fits, with room for a long note.';
const WHY = 'Two notes on models are in Research/AI already.';

const CHAT = [
  '---', 'kind: chat', 'provider: openai-compat', 'model: scripted-model', 'title: "Local models"',
  `created: "${DAY}T09:02:00"`, `updated: "${DAY}T09:02:31"`, 'readForeign: ["Web search"]', '---', '',
  `## User \u2014 ${DAY}T09:02:00`, '', 'What fits into 12 GB?', '',
  `## Assistant \u2014 ${DAY}T09:02:31`, `<!-- drey: ${JSON.stringify({ durationMs: 27000, model: 'scripted-model' })} -->`, '',
  // The headings of an answer stand one level below the turn's in the note.
  LONG.replace(/^## /gm, '### '), '',
].join('\n');

const handOver = (name: string, user: RegExp, file: string): ScriptedRule => ({
  name,
  when: { offers: 'file_report', user, test: (r) => r.messages.at(-1)?.role === 'user' },
  times: 1,
  reply: { toolCalls: [{ name: 'file_report', args: { path: file, text: REPORT, why: WHY } }] },
});

const model = new ScriptedModel([]);

test.beforeAll(async () => {
  await model.start(PORT);
});
test.afterAll(async () => {
  await model.stop();
});
test.beforeEach(() => {
  model.requests.length = 0;
  model.answered.length = 0;
  model.script([
    { name: 'title', when: { noTools: true }, reply: { content: 'Local models' } },
    handOver('first', /write me a report/i, 'Research/AI/Local models for 12 GB.md'),
    handOver('second', /one more report/i, 'Research/AI/Speed.md'),
    { name: 'said', when: { afterTool: 'file_report' }, reply: { content: SHORT } },
  ]);
});

test.use({
  seedVault: {
    'Garden/Beds.md': '# Beds\n\nThree of them.\n',
    'Projects/Winter mode.md': '# Winter mode\n\nSnow.\n',
    'Research/AI/Small models.md': '# Small models\n\nHis own words.\n',
    'Research/AI/Quantization.md': '# Quantization\n\nFour bits.\n',
    'Research/Trees.md': '# Trees\n\nOaks.\n',
    [CHAT_PATH]: CHAT,
  },
  launchArgs: ['--force-device-scale-factor=2'],
  appConfig: {
    plugins: { disabled: ['sample', 'templates', 'browser', 'drawio', 'ocr'] },
    spellcheck: { enabled: false },
    // "Create and move freely": a report asks for its place all the same.
    tools: { vault: { write: 'auto' } },
    llm: { enabled: true, provider: 'openai-compat', baseUrl: `http://127.0.0.1:${PORT}/v1`, apiKey: null, model: 'scripted-model' },
  },
});

async function assistantAlone(page: Page): Promise<Locator> {
  await page.setViewportSize({ width: 1500, height: 1000 });
  await viewSwitcher(page).pick('Notes');
  await arrangeDocks(page, { left: ['Files'], shown: ['assistant'], collapsed: [], flexes: {} });
  await page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem('drey.dock') ?? '{}') as { active: string; views: Record<string, Record<string, unknown>> };
    saved.views[saved.active]!['rightW'] = 620;
    localStorage.setItem('drey.dock', JSON.stringify(saved));
  });
  await reloadApp(page);
  await showDockPanel(page, 'assistant', 'Assistant');
  const panel = page.locator('app-panel-frame', { has: page.locator('.assistant-panel') });
  await expect(panel.locator('.assistant-thread .tx-reply').first()).toBeVisible({ timeout: 30_000 });
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  return panel;
}

async function shot(page: Page, panel: Locator, name: string): Promise<void> {
  if (OUT !== '') {
    fs.mkdirSync(OUT, { recursive: true });
    await page.mouse.move(2, 2); // no hover card over the picture
    await page.waitForTimeout(500);
    const box = (await panel.boundingBox())!;
    await page.screenshot({ path: path.join(OUT, `${name}.png`), clip: box });
  }
}

async function ask(page: Page, panel: Locator, words: string): Promise<Locator> {
  await panel.locator('.assistant-composer .composer-input .cm-content').click();
  await page.keyboard.type(words);
  await page.keyboard.press('Enter');
  const card = panel.locator('.report-card');
  await expect(card).toBeVisible({ timeout: 90_000 });
  await expect(panel.locator('.assistant-thread .tx-reply').last()).toContainText(SHORT);
  return card;
}

test('a report asks where it goes, is written there, and joins an existing note only at its end', async ({ page, vaultDir }) => {
  test.setTimeout(300_000);
  const at = (...parts: string[]): string => path.join(vaultDir, ...parts);
  const panel = await assistantAlone(page);

  // A · The seeded long answer shows the button; the question opens without a model, and Cancel shuts it.
  const save = panel.locator('.report-save');
  await expect(save).toBeVisible();
  await save.scrollIntoViewIfNeeded();
  await shot(page, panel, '5-button-under-a-long-answer');
  await save.click();
  await expect(panel.locator('.report-name')).toHaveValue('What fits into 12 GB');
  await panel.getByRole('button', { name: 'Cancel' }).click();
  await expect(panel.locator('.report-card')).toHaveCount(0);
  expect(model.requests.filter((request) => request.tools.length > 0)).toHaveLength(0);

  // B · The report waits: folder, reason, name and what was read, no text of it, nothing in the vault.
  const card = await ask(page, panel, 'Write me a report on local models');
  await expect(card.locator('.report-folder-path')).toHaveText('Research/AI');
  await expect(card.locator('.report-name')).toHaveValue('Local models for 12 GB');
  await expect(card).toContainText(WHY);
  await expect(card).toContainText('Text from others went into it: Web search.');
  await expect(card).not.toContainText('Measure it on your own card');
  expect(fs.existsSync(at('Research', 'AI', 'Local models for 12 GB.md'))).toBe(false);
  expect(lastOf(model.answersOf('said')[0]!, 'tool')).toContain('handed over');
  await card.scrollIntoViewIfNeeded();
  await shot(page, panel, '1-question');

  // C · Another folder.
  await card.locator('.report-folder').click();
  const list = page.locator('.report-folders');
  await expect(list.locator('.assistant-picker-row').first()).toContainText('Research/AI');
  await expect(list.locator('.assistant-picker-row').first()).toContainText('Suggested');
  await shot(page, panel, '2-another-folder');
  await page.keyboard.type('gard');
  await expect(list.locator('.assistant-picker-row')).toHaveCount(1);
  await page.keyboard.press('Enter');
  await expect(card.locator('.report-folder-path')).toHaveText('Garden');

  // D · Create note: written at once, and the chat holds its place instead of its text.
  await card.getByRole('button', { name: 'Create note' }).click();
  const filed = panel.locator('.report-filed');
  await expect(filed).toContainText('Local models for 12 GB');
  await expect(panel.locator('.report-card')).toHaveCount(0);
  expect(fs.readFileSync(at('Garden', 'Local models for 12 GB.md'), 'utf8')).toContain('Measure it on your own card.');
  await expect.poll(() => fs.readFileSync(at(...CHAT_PATH.split('/')), 'utf8')).not.toContain('Measure it on your own card.');
  await filed.scrollIntoViewIfNeeded();
  await shot(page, panel, '4-filed');
  await filed.click();
  await expect(page.locator('.tab.active, [role="tab"][aria-selected="true"]').filter({ hasText: 'Local models for 12 GB' })).toHaveCount(1);

  // E · The name of a note that exists: its words stay, the report follows them.
  const second = await ask(page, panel, 'One more report please');
  await second.locator('.report-name').fill('Small models');
  await expect(second).toContainText('This note exists. The report goes to its end as a section.');
  await second.scrollIntoViewIfNeeded();
  await shot(page, panel, '3-name-exists');
  await second.getByRole('button', { name: 'Add to that note' }).click();
  const note = at('Research', 'AI', 'Small models.md');
  // After text from others a change to an existing note is shown and asked, like any other.
  const dialog = page.locator('[role="dialog"], dialog').filter({ hasText: 'Small models' }).last();
  await expect(dialog).toBeVisible({ timeout: 30_000 });
  expect(fs.readFileSync(note, 'utf8')).toBe('# Small models\n\nHis own words.\n');
  await shot(page, page.locator('body'), '3b-asked-before-adding');
  await dialog.locator('button.primary, button[type="submit"], .btn-primary').last().click();
  await expect.poll(() => fs.readFileSync(note, 'utf8')).toMatch(/^# Small models\n\nHis own words\.\n[\s\S]*Measure it on your own card\./);
  await expect(panel.locator('.report-card')).toHaveCount(0);
});
