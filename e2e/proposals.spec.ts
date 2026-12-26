import * as fs from 'node:fs';
import * as path from 'node:path';
import type { Locator } from '@playwright/test';
import { openAssistant } from './fixtures/assistant-head';
import { sendFromComposer } from './fixtures/composer-send';
import { test, expect, type Page } from './fixtures/drey';
import { setEditorMode } from './fixtures/editor-mode';
import { ensureOut, OUT, sizeWindow } from './fixtures/fidelity-desk';
import { ASKED, CHEAP, CHEAP_NEW, IDEA, IDEA_NEW, PLAN_2027, PROPOSING_MODEL, RULES, TRIP, TRIP_NEW, TRIPS } from './fixtures/proposed-notes';
import { lastOf, ScriptedModel } from './fixtures/scripted-model';
import { workerPort } from './fixtures/worker-port';

/**
 * What a review proposes stands in the text (`src/app/changes-view`, decided in `src/app/comments/proposals`) and is written place by place on Accept;
 * and a second request sees what the first one wrote. The model is scripted. With `DREY_FIDELITY_SHOTS=1` it writes
 * the pictures.
 */
const PORT = workerPort(42163);
const model = new ScriptedModel(PROPOSING_MODEL);
test.beforeAll(() => model.start(PORT));
test.afterAll(() => model.stop());

test.use({
  seedVault: { 'reisen.md': TRIPS, 'plan.md': PLAN_2027 },
  launchArgs: ['--force-device-scale-factor=1'],
  appConfig: {
    plugins: { disabled: ['sample', 'tickets', 'templates', 'browser', 'drawio', 'ocr'] },
    spellcheck: { enabled: false },
    appearance: { theme: 'dark' },
    llm: { enabled: true, provider: 'openai-compat', baseUrl: `http://127.0.0.1:${PORT}/v1`, apiKey: null, model: 'scripted-model' },
    tools: { vault: { write: 'confirm' } },
  },
});

const panel = (page: Page): Locator => page.locator('.assistant-panel').first();
const bar = (page: Page): Locator => page.locator('app-proposal-bar');
const count = (page: Page): Locator => bar(page).locator('.count');
const act = (within: Locator, name: string): Locator => within.locator(`.cm-proposal-btn[data-act="${name}"]`);

async function open(page: Page, file: string): Promise<Locator> {
  await openAssistant(page);
  await page.locator('app-dock[side="left"] .node.file', { hasText: new RegExp(`^\\s*${file}`) }).click();
  const editor = page.locator('app-editor .cm-editor').first();
  await expect(editor.locator('.cm-content')).toContainText(file === 'plan.md' ? 'Hütte suchen' : 'Reisen');
  return editor;
}

async function review(page: Page): Promise<Locator> {
  const editor = await open(page, 'reisen.md');
  await sendFromComposer(panel(page), ASKED.review, model);
  await expect(count(page)).toHaveText('2 proposals, 1 question', { timeout: 30_000 });
  return editor;
}

async function shot(page: Page, name: string): Promise<void> {
  if (process.env['DREY_FIDELITY_SHOTS'] === '1') {
    ensureOut();
    await page.mouse.move(2, 2);
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(OUT, `${name}.png`) });
    const text = page.locator('app-editor .cm-scroller');
    const height = await text.evaluate((el) => el.scrollHeight);
    const size = await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }));
    await page.setViewportSize({ width: size.width, height: Math.max(size.height, height + 130) });
    await page.waitForTimeout(400);
    await page.locator('app-editor').first().screenshot({ path: path.join(OUT, `${name}-whole.png`) });
    await page.setViewportSize(size);
  }
}

test('a review stands in the text; each place is accepted or rejected on its own, and Undo takes it back', async ({ page, electronApp, vaultDir }) => {
  await sizeWindow(electronApp);
  const onDisk = (file = 'reisen.md'): string => fs.readFileSync(path.join(vaultDir, file), 'utf8');
  const editor = await review(page);
  await expect(panel(page).locator('.changed-note')).toHaveText('reisen.md2 proposals, 1 question');
  expect(onDisk()).toBe(TRIPS);
  // Only the words that differ, as in *Changes*.
  await expect(editor.locator('td del')).toHaveText('Nächstes Mal früher');
  await expect(editor.locator('td ins')).toHaveText('Hütten für die nächste Tour bis Ende Februar');
  await expect(editor.locator('.cm-change-box small')).toHaveText(['Now in the note', 'Proposed']);
  // The old side is the note's own line.
  await expect(editor.locator('.cm-line.cm-proposal-now')).toHaveText(IDEA);
  await expect(editor.locator('.cm-change-box .cm-change-body').last()).toHaveText(IDEA_NEW);
  await expect(editor.locator('.cm-question-answer span')).toHaveText([`Im Satz: “${CHEAP_NEW}”`, 'In der Tabelle: “2023, Rügen” instead of “2022, Rügen”']);
  await expect(page.locator('app-review-card')).toHaveCount(0);
  await shot(page, 'proposals');

  // The pointer and the focus move nothing.
  const box = (): Promise<unknown> => editor.locator('.cm-content').evaluate((el) => [...el.querySelectorAll('.cm-line, tr, .cm-question')].map((part) => Math.round(part.getBoundingClientRect().top - el.getBoundingClientRect().top)));
  const still = await box();
  await act(editor, 'accept').first().hover();
  expect(await box()).toEqual(still);
  await act(editor, 'reject').last().focus();
  expect(await box()).toEqual(still);

  await act(editor, 'accept').first().click();
  await expect(count(page)).toHaveText('1 proposal, 1 question');
  await expect.poll(() => onDisk()).toBe(TRIPS.replace(TRIP, TRIP_NEW));
  await act(editor, 'reject').click();
  await expect(count(page)).toHaveText('1 question');
  await act(editor, 'take').first().click();
  await expect(bar(page).locator('.bar')).toHaveCount(0);
  await expect.poll(() => onDisk()).toBe(TRIPS.replace(TRIP, TRIP_NEW).replace(CHEAP, CHEAP_NEW));
  const beside = onDisk('reisen.md.review.yaml');
  expect(beside.match(/x_drey_outcome: accepted/g)).toHaveLength(1);
  expect(beside.match(/x_drey_outcome: rejected/g)).toHaveLength(1);

  // Accepted places are steps: the bar of the changes takes the last one back.
  await page.locator('app-change-bar [data-change="undo"]').click();
  await expect.poll(() => onDisk()).toBe(TRIPS.replace(TRIP, TRIP_NEW));
});

test('Accept all takes what is open; a place he wrote into is refused and says so', async ({ page, electronApp }) => {
  await sizeWindow(electronApp);
  const editor = await review(page);
  await setEditorMode(page.locator('app-editor').first(), 'source');
  await expect(editor.locator('.cm-content')).toContainText('| 2024 | Dolomiten |');
  await expect(act(editor, 'accept')).toHaveCount(2);
  await expect(editor.locator('del').first()).toHaveCSS('text-decoration-line', 'line-through');
  await shot(page, 'proposals-source');
  await editor.locator('.cm-line', { hasText: 'Als Nächstes' }).first().click();
  await page.keyboard.press('End');
  await page.keyboard.type(' Oder in die Berge.');
  await expect(editor.locator('.cm-content')).toContainText('Oder in die Berge.');
  await bar(page).locator('[data-proposals="accept"]').click();
  await expect(editor.locator('.cm-content')).toContainText(TRIP_NEW);
  await expect(editor.locator('.cm-content')).toContainText('Oder in die Berge.');
});

test('in 470 px the reason stands over the buttons and nothing scrolls sideways', async ({ page, electronApp }) => {
  await sizeWindow(electronApp);
  await open(page, 'reisen.md');
  await page.evaluate(() => (document.querySelector<HTMLElement>('app-editor')!.style.cssText = 'width: 470px; flex: none;'));
  const editor = await review(page);
  await expect(bar(page).locator('[data-proposals="reject"]')).toHaveCount(0);
  const sideways = await editor.locator('.cm-scroller').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(sideways).toBe(0);
  // Everything of the head has room.
  expect(await page.locator('app-editor .chrome').first().evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
  await shot(page, 'proposals-narrow');
});

const RULES_HEAD = '## Vorgaben für die Planung (Details)';
const times = (text: string): number => text.split(RULES_HEAD).length - 1;
/** What the model was given with its last request for the ferry. */
const given = (): string => lastOf(model.answersOf('ferry').at(-1)!, 'user');

for (const [name, tab, chat] of [
  ['the same conversation', 'saved', 'same'],
  ['a tab that is ahead of its file', 'ahead', 'same'],
  ['a question asked again after the conversation was rewritten', 'saved', 'rewritten'],
] as const) {
  test(`the second request is given what the first one wrote: ${name}`, async ({ page, electronApp, vaultDir }) => {
    await sizeWindow(electronApp);
    const editor = await open(page, 'plan.md');
    if (tab === 'ahead') {
      await editor.locator('.cm-line', { hasText: 'Eine Reise' }).click();
      await page.keyboard.press('End');
      await page.keyboard.type(' Von mir.');
    }
    await sendFromComposer(panel(page), ASKED.rules, model);
    await expect(editor.locator('.cm-content')).toContainText('Vorgaben für die Planung', { timeout: 30_000 });
    await expect(panel(page)).toContainText('Erledigt.');
    if (chat === 'rewritten') {
      // The first request is taken out of the conversation; its text is in the note all the same.
      await panel(page).locator('.tx-you').first().hover();
      await panel(page).getByRole('button', { name: 'Replay from here' }).first().click();
      await expect(panel(page).locator('.assistant-thread:not([hidden]) .tx-you')).toHaveCount(0);
    }
    await sendFromComposer(panel(page), ASKED.ferry, model);
    await expect(editor.locator('.cm-content')).toContainText('bis 2. Februar', { timeout: 30_000 });
    expect(times(given())).toBe(1);
    expect(given()).toContain(RULES.trim());
    expect(given().includes('Von mir.')).toBe(tab === 'ahead');
    await page.keyboard.press('Control+S');
    await expect.poll(() => fs.readFileSync(path.join(vaultDir, 'plan.md'), 'utf8')).toContain('bis 2. Februar');
    expect(times(fs.readFileSync(path.join(vaultDir, 'plan.md'), 'utf8'))).toBe(1);
  });
}
