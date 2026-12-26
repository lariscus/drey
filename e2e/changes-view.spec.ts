import * as fs from 'node:fs';
import * as path from 'node:path';
import type { Locator } from '@playwright/test';
import { openAssistant } from './fixtures/assistant-head';
import { ASK, BEFORE, CHANGING_MODEL, MORE_BEFORE, OLD_A, OLD_B, PLAN, RELEASE } from './fixtures/changed-notes';
import { test, expect, type Page } from './fixtures/drey';
import { ensureOut, OUT, sizeWindow } from './fixtures/fidelity-desk';
import { ScriptedModel } from './fixtures/scripted-model';
import { workerPort } from './fixtures/worker-port';

/**
 * What the assistant changed in a note he asked it to change: the bar in the note's head (`src/app/changes`) and the
 * drawing in the text (`src/app/changes-view`), the result with a bar beside each place, and old and new inside the
 * text and the table. The model is scripted. With `DREY_FIDELITY_SHOTS=1` it writes the pictures.
 */
const PORT = workerPort(41963);
const model = new ScriptedModel(CHANGING_MODEL);
test.beforeAll(() => model.start(PORT));
test.afterAll(() => model.stop());

const config = (theme: 'dark' | 'light'): Record<string, unknown> => ({
  plugins: { disabled: ['sample', 'tickets', 'templates', 'browser', 'drawio', 'ocr'] },
  spellcheck: { enabled: false },
  appearance: { theme },
  llm: { enabled: true, provider: 'openai-compat', baseUrl: `http://127.0.0.1:${PORT}/v1`, apiKey: null, model: 'scripted-model' },
  tools: { vault: { write: 'confirm' } },
});

test.use({
  seedVault: { 'reisen.md': BEFORE, 'packliste.md': MORE_BEFORE, 'plan.md': PLAN, 'versionsplan.md': RELEASE },
  launchArgs: ['--force-device-scale-factor=1'],
  appConfig: config('dark'),
});

const bar = (page: Page): Locator => page.locator('app-change-bar');
const count = (page: Page): Locator => bar(page).locator('.count [role="status"]');

async function open(page: Page, file: string): Promise<Locator> {
  await openAssistant(page);
  await page.locator('app-dock[side="left"] .node.file', { hasText: new RegExp(`^\\s*${file}`) }).click();
  const editor = page.locator('app-editor .cm-editor').first();
  await expect(editor.locator('.cm-content')).toContainText({ 'reisen.md': 'Reisen', 'packliste.md': 'Packliste', 'versionsplan.md': 'Versionsplan' }[file] ?? 'Plan');
  return editor;
}

async function ask(page: Page, request: string, places: number): Promise<void> {
  await page.locator('.assistant-panel .assistant-composer .composer-input .cm-content').click();
  await page.keyboard.type(request);
  await page.keyboard.press('Enter');
  await expect(count(page)).toHaveText(new RegExp(`^${places} places?`), { timeout: 30_000 });
}

async function show(page: Page, view: 'Result' | 'Changes'): Promise<void> {
  const segment = bar(page).getByRole('button', { name: view, exact: true });
  await segment.click();
  await expect(segment).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('app-editor .cm-change-bar').first()).toBeAttached();
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
}

async function shot(page: Page, name: string): Promise<void> {
  if (process.env['DREY_FIDELITY_SHOTS'] === '1') {
    ensureOut();
    await page.mouse.move(2, 2);
    await page.screenshot({ path: path.join(OUT, `${name}.png`) });
    // The whole note, as the approved pictures show it.
    const text = page.locator('app-editor .cm-scroller');
    const height = await text.evaluate((el) => el.scrollHeight);
    const size = await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }));
    await page.setViewportSize({ width: size.width, height: Math.max(size.height, height + 130) });
    await page.waitForTimeout(400);
    await page.locator('app-editor').first().screenshot({ path: path.join(OUT, `${name}-whole.png`) });
    await page.setViewportSize(size);
  }
}

/** In the packing list: four in the table, seven in the blocks around it. */
const LIST_PLACES = 11;
const UNDO = '.cm-change-undo:not([hidden])';

test('the result has only the bars; the changes stand in the text and in the table, and one can be taken back', async ({ page, electronApp, vaultDir }) => {
  await sizeWindow(electronApp);
  const editor = await open(page, 'reisen.md');
  await ask(page, ASK.trips, 6);
  // The note fitted the window and is longer now: it still stands at its top.
  expect(await editor.locator('.cm-scroller').evaluate((el) => [el.scrollTop, el.scrollHeight > el.clientHeight])).toEqual([0, true]);
  await expect(editor.locator('.cm-change-bar:not([hidden])')).toHaveCount(6);
  await expect(editor.locator(UNDO)).toHaveCount(0);
  await expect(editor.locator('del, ins, .cm-change-box')).toHaveCount(0);
  await shot(page, 'changes-result');

  await show(page, 'Changes');
  await expect(editor.locator('.cm-line del')).toHaveText('der letzten Jahre');
  await expect(editor.locator('.cm-line ins')).toHaveText('seit 2021');
  await expect(editor.locator('.cm-change-box small')).toHaveText(['Before', 'Now', 'Before', 'Now']);
  await expect(editor.locator('.cm-change-box-old .cm-change-body')).toHaveText([OLD_A, OLD_B]);
  await expect(editor.locator('tr.cm-change-row-added')).toHaveCount(3);
  await expect(editor.locator('.cm-change-bar:not([hidden])')).toHaveCount(3);
  await expect(editor.locator('.cm-changes-margin .cm-change-sign-plus:not([hidden])')).toHaveCount(3);
  await expect(editor.locator(UNDO)).toHaveCount(6);
  await shot(page, 'changes-changes');

  // By keyboard: the row is as before, the focus is on the next place's button.
  await editor.locator(UNDO).nth(2).focus();
  await page.keyboard.press('Enter');
  await expect(editor.locator('.cm-change-box-old .cm-change-body')).toHaveText([OLD_A]);
  await expect(editor.locator(UNDO)).toHaveCount(5);
  await expect(editor.locator(UNDO).nth(2)).toBeFocused();
  await expect(editor.locator('tr').nth(2)).toContainText('das müssen wir noch mal machen.');
  await expect(count(page)).toHaveText('5 places changed');
  await expect.poll(() => fs.readFileSync(path.join(vaultDir, 'reisen.md'), 'utf8')).toContain(OLD_B);
});

/** The top of the row or line that is cut by the window's upper edge or starts under it. */
const topOf = (target: Locator): Promise<number> => target.evaluate((el) => el.getBoundingClientRect().top - el.closest('.cm-scroller')!.getBoundingClientRect().top);

test('switching leaves the block at the top of the window where it is, there and back', async ({ page, electronApp }) => {
  await sizeWindow(electronApp);
  const editor = await open(page, 'reisen.md');
  await ask(page, ASK.trips, 6);
  // A window lower than the text, so that every row can stand at its top.
  await page.evaluate(() => document.querySelector<HTMLElement>('app-editor .cm-editor')!.style.setProperty('height', '260px'));
  await show(page, 'Result');
  const target = editor.locator('tr', { hasText: 'Lissabon' });
  await target.evaluate((el) => {
    const scroller = el.closest('.cm-scroller')!;
    scroller.scrollTop += el.getBoundingClientRect().top - scroller.getBoundingClientRect().top + 10;
  });
  await expect.poll(() => topOf(target)).toBeCloseTo(-10, 0);
  await show(page, 'Changes');
  expect(Math.abs((await topOf(target)) + 10)).toBeLessThan(2);
  await show(page, 'Result');
  expect(Math.abs((await topOf(target)) + 10)).toBeLessThan(2);
});

test('in 470 px the buttons fit beside the text, nothing scrolls sideways and nothing moves under the pointer', async ({ page, electronApp }) => {
  await sizeWindow(electronApp);
  const editor = await open(page, 'reisen.md');
  await page.evaluate(() => (document.querySelector<HTMLElement>('app-editor')!.style.cssText = 'width: 470px; flex: none;'));
  const width = (): Promise<number[]> =>
    editor.locator('.cm-line', { hasText: 'Als Nächstes' }).evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      const rect = range.getBoundingClientRect();
      return [rect.left, rect.width, rect.height];
    });
  const plain = await width();
  await ask(page, ASK.trips, 6);
  expect(await width()).toEqual(plain);
  await show(page, 'Changes');
  expect(await width()).toEqual(plain);
  const fits = await editor.evaluate((el) => {
    const scroller = el.querySelector('.cm-scroller')!;
    const text = Math.max(...[...el.querySelectorAll('.lp-table table, .cm-line ins')].map((part) => part.getBoundingClientRect().right));
    const buttons = [...el.querySelectorAll('.cm-change-undo:not([hidden])')].map((button) => button.getBoundingClientRect());
    return {
      sideways: scroller.scrollWidth - scroller.clientWidth,
      right: Math.max(...buttons.map((b) => b.right)) <= scroller.getBoundingClientRect().left + scroller.clientWidth,
      left: Math.min(...buttons.map((b) => b.left)) >= text,
    };
  });
  expect(fits).toEqual({ sideways: 0, right: true, left: true });
  const height = await editor.locator('.cm-content').evaluate((el) => el.getBoundingClientRect().height);
  await editor.locator(UNDO).nth(1).hover();
  await editor.locator('.cm-change-box-old').first().hover();
  expect(await editor.locator('.cm-content').evaluate((el) => el.getBoundingClientRect().height)).toBe(height);
  await shot(page, 'changes-narrow');
});

/** Whether the text stands inside the window. */
const inWindow = (editor: Locator, text: string): Promise<boolean> =>
  editor.evaluate((el, wanted) => {
    const box = el.querySelector('.cm-scroller')!.getBoundingClientRect();
    const found = [...el.querySelectorAll('.cm-line, .cm-change-gone')].find((part) => part.textContent?.includes(wanted));
    const at = found?.getBoundingClientRect();
    return at !== undefined && at.top >= box.top && at.bottom <= box.bottom;
  }, text);

test('the arrows, the menu of requests, Undo with his own words kept, and Done', async ({ page, electronApp, vaultDir }) => {
  await sizeWindow(electronApp);
  const editor = await open(page, 'plan.md');
  // Two paragraphs changed, one gone; the blank line that came is no place.
  await ask(page, ASK.plan, 3);
  await show(page, 'Changes');
  const next = bar(page).getByRole('button', { name: 'Next place' });
  for (const text of ['Punkt 3 ', 'Punkt 30 ', 'Punkt 50 ', 'Punkt 3 ']) {
    await next.click();
    await expect.poll(() => inWindow(editor, text), text).toBe(true);
  }
  await bar(page).getByRole('button', { name: 'Previous place' }).click();
  await expect.poll(() => inWindow(editor, 'Punkt 50 ')).toBe(true);

  // His own words are not a place, and the marks are there again after the count.
  await editor.locator('.cm-line', { hasText: 'Punkt 50 ' }).click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type('Von mir.');
  await page.waitForTimeout(600);
  await expect(count(page)).toHaveText('3 places changed');
  await expect(editor.locator('del, ins').filter({ hasText: 'Von mir' })).toHaveCount(0);

  await ask(page, ASK.point, 1);
  await bar(page).locator('button.count').click();
  await page.getByRole('menuitemradio', { name: /^All since/ }).click();
  await expect(count(page)).toHaveText('4 places changed');
  await bar(page).locator('button.count').click();
  await page.getByRole('menuitemradio', { name: /^Last request/ }).click();
  await expect(count(page)).toHaveText('1 place changed');
  await bar(page).locator('[data-change="undo"]').click();
  await expect(count(page)).toHaveText('3 places changed');
  await bar(page).locator('[data-change="undo"]').click();
  await expect(count(page)).toHaveCount(0);
  await expect(editor.locator('.cm-change-bar')).toHaveCount(0);
  await page.keyboard.press('Control+S');
  await expect.poll(() => fs.readFileSync(path.join(vaultDir, 'plan.md'), 'utf8').trimEnd()).toBe(`${PLAN}Von mir.`);

  await ask(page, ASK.point, 1);
  await bar(page).locator('[data-change="done"]').click();
  await expect(count(page)).toHaveCount(0);
  await expect(editor.locator('.cm-change-bar')).toHaveCount(0);
  await expect.poll(() => fs.readFileSync(path.join(vaultDir, 'plan.md'), 'utf8')).toContain('nicht kürzer ist');
});

interface Beside {
  /** How far the table reaches beyond the text at the left. */
  readonly reach: number;
  /** The smallest gap from the marks of the table's rows to the table, at both sides; negative: they lie over it. */
  readonly marks: number;
  readonly buttons: number;
  /** What is left between the outermost button and the window's edge. */
  readonly edge: number;
  readonly sideways: number;
  /** The left edges of the buttons, the paragraph's first. */
  readonly at: readonly number[];
}

/** Where the marks stand beside the table (every place but the first is a row of it). */
const beside = (editor: Locator): Promise<Beside> =>
  editor.evaluate((el) => {
    const scroller = el.querySelector('.cm-scroller')!;
    const table = el.querySelector('.lp-table')!.getBoundingClientRect();
    const text = [...el.querySelectorAll('.cm-line')].find((line) => line.textContent?.includes('Nach der Tabelle'))!.getBoundingClientRect();
    const boxes = (selector: string): DOMRect[] => [...el.querySelectorAll(selector)].map((part) => part.getBoundingClientRect());
    const left = boxes('.cm-changes-margin > .cm-change-bar:not([hidden]), .cm-changes-margin > .cm-change-sign:not([hidden])').filter((mark) => mark.top >= table.top);
    const all = boxes('.cm-change-undo:not([hidden])');
    const right = all.filter((button) => button.top >= table.top);
    const round = Math.round;
    return {
      reach: round(text.left - table.left),
      marks: round(Math.min(...left.map((mark) => table.left - mark.right))),
      buttons: round(Math.min(...right.map((button) => button.left - table.right), 999)),
      edge: round(scroller.getBoundingClientRect().left + scroller.clientWidth - Math.max(...all.map((button) => button.right), 0)),
      sideways: scroller.scrollWidth - scroller.clientWidth,
      at: all.map((button) => round(button.left)),
    };
  });

test('a table shown wider keeps its marks beside it, through both views, Undo and back', async ({ page, electronApp }) => {
  await electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(1920, 1000));
  const editor = await open(page, 'versionsplan.md');
  await ask(page, ASK.release, 3);
  await show(page, 'Changes');
  const plain = await beside(editor);
  expect(plain).toMatchObject({ reach: 0, sideways: 0 });
  // The text of a box stays readable in a crowded table, which scrolls instead.
  const boxes = await editor.locator('.lp-table .cm-change-box').evaluateAll((all) => all.map((box) => box.getBoundingClientRect().width));
  expect(boxes).toHaveLength(2);
  expect(Math.min(...boxes)).toBeGreaterThan(150);
  await shot(page, 'changes-crowded-table');

  const wider = editor.locator('.lp-table .lp-width');
  await editor.locator('.lp-table').hover();
  await wider.click();
  await expect(wider).toHaveAttribute('aria-pressed', 'true');
  const wide = async (view: 'Result' | 'Changes'): Promise<Beside> => {
    await expect.poll(async () => (await beside(editor)).reach, view).toBeGreaterThan(100);
    await expect.poll(async () => (await beside(editor)).marks, view).toBeGreaterThanOrEqual(0);
    await expect.poll(async () => (await beside(editor)).buttons, view).toBeGreaterThanOrEqual(0);
    const now = await beside(editor);
    expect(now.edge).toBeGreaterThanOrEqual(0);
    expect(now.sideways).toBe(0);
    return now;
  };
  // The paragraph's own button stays beside the text.
  expect((await wide('Changes')).at[0]).toBe(plain.at[0]);
  await shot(page, 'changes-wide');

  await show(page, 'Result');
  await expect(wider).toHaveAttribute('aria-pressed', 'true');
  await wide('Result');
  await show(page, 'Changes');
  await wide('Changes');
  await editor.locator(UNDO).last().click();
  await expect(count(page)).toHaveText('2 places changed');
  await expect(wider).toHaveAttribute('aria-pressed', 'true');
  await wide('Changes');

  await editor.locator('.lp-table').hover();
  await wider.click();
  await expect.poll(async () => (await beside(editor)).at).toEqual(plain.at.slice(0, 2));
});

for (const theme of ['dark', 'light'] as const) {
  test.describe(theme, () => {
    test.use({ appConfig: config(theme) });

    test('columns, removed rows and blocks, headings, lists, a quote and code', async ({ page, electronApp }) => {
      await sizeWindow(electronApp);
      const editor = await open(page, 'packliste.md');
      await ask(page, ASK.list, LIST_PLACES);
      await show(page, 'Changes');
      await expect(editor.locator('.cm-change-col-gone')).toHaveText(['Wo', 'Keller', 'Küche', 'Flur']);
      await expect(editor.locator('.cm-change-col-added')).toHaveText(['Gewicht', '2 kg', '200 g']);
      await expect(editor.locator('tr.cm-change-row-gone')).toContainText('Kocher');
      await expect(editor.locator('.cm-change-gone').first()).toHaveText('Dieser Absatz steht nicht mehr da.');
      // A short cell stays in its line.
      await expect(editor.locator('.lp-table td', { hasText: '23' })).toHaveText('23');
      await expect(editor.locator('.lp-table .cm-change-box')).toHaveCount(0);
      await shot(page, `changes-more-${theme}`);
    });
  });
}
