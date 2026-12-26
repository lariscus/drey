import * as path from 'node:path';
import type { Locator } from '@playwright/test';
import { test, expect, waitForStartup, type Page } from './fixtures/drey';
import { ensureOut, OUT, sizeWindow } from './fixtures/fidelity-desk';

/**
 * What the assistant changed in a note, drawn in place (`src/app/changes-view`): the result with a bar beside each
 * place, and old and new inside the text and the table. Driven through the drawing's test seam. With
 * `DREY_FIDELITY_SHOTS=1` it writes the pictures.
 */
const OLD_A =
  'Erst mit dem Nachtzug bis Villach, dann mit dem Bus weiter, der Bus hatte zwei Stunden Verspätung und wir standen am Bahnhof ohne Kaffee, also eigentlich ganz am Anfang schon schlechte Laune, dann aber am See alles gut, das Zimmer war klein, der Balkon groß, und am dritten Tag die Wanderung auf den Berg, die viel länger war als gedacht, und danach die Suppe in der Hütte, die beste Suppe überhaupt.';
const OLD_B =
  'Mit dem Auto, das war die Fahrt, wo unterwegs der Reifen kaputt ging, irgendwo hinter Rostock, und der Mann vom Abschleppdienst hat uns dann das Fischbrötchen empfohlen, das war dann wirklich gut, sonst viel Wind, viel Regen, zwei Tage Sonne, und das Museum mit den Schiffen haben wir nicht geschafft, das müssen wir noch mal machen.';
const NEW_A =
  'Anreise mit Nachtzug und Bus, zwei Stunden Verspätung in Villach. Zimmer klein, aber mit großem Balkon zum See. Höhepunkt: die lange Bergwanderung am dritten Tag und die Suppe in der Hütte.';
const NEW_B = 'Anreise mit dem Auto, Reifenpanne hinter Rostock. Viel Wind und Regen, zwei Sonnentage. Offen geblieben: das Schifffahrtsmuseum.';
const row = (year: string, trip: string, note: string): string => `| ${year} | ${trip} | ${note} |`;
const note = (intro: string, rows: readonly string[], more: readonly string[] = []): string =>
  [
    '# Reisen',
    '',
    `Unsere Reisen ${intro}, damit wir nichts vergessen.`,
    '',
    '| Jahr | Reise | Bemerkung |',
    '| --- | --- | --- |',
    ...rows,
    '',
    '## Ideen',
    '',
    'Als Nächstes vielleicht wieder ans Wasser, aber diesmal mit weniger Gepäck und einer früheren Buchung, weil im Sommer immer alles voll ist.',
    '',
    'Am günstigsten war bisher Rügen im Sommer 2023.',
    '',
    ...more,
  ].join('\n');
const BEFORE = note('der letzten Jahre', [row('2021', 'Weißensee', OLD_A), row('2022', 'Rügen', OLD_B)]);
const NOW = note('seit 2021', [
  row('2021', 'Weißensee', NEW_A),
  row('2022', 'Rügen', NEW_B),
  row('2023', 'Lissabon', 'Fünf Tage Stadt, ein Tag am Meer. Die Straßenbahn 28 war überfüllt, zu Fuß war es schöner. Bestes Essen in einer kleinen Taverne in der Alfama.'),
  row('2024', 'Dolomiten', 'Hüttentour über vier Etappen. Zweite Etappe wegen Gewitter abgekürzt, sonst Traumwetter. Nächstes Mal früher buchen.'),
  row('2025', 'Kopenhagen', 'Mit dem Fahrrad durch die Stadt, Ausflug nach Malmö. Teuer, aber die Räder waren im Hotel dabei.'),
]);

/** Everything the approved pictures do not show: columns, removed rows and blocks, headings, lists, code, a quote. */
const MORE_BEFORE = [
  '# Packliste',
  '',
  'Dieser Absatz steht nicht mehr da.',
  '',
  '| Was | Wo | Menge |',
  '| --- | --- | --- |',
  '| Zelt | Keller | 1 |',
  '| Kocher | Küche | 1 |',
  '| Lampe | Flur | 2 |',
  '',
  '## Vor der Fahrt noch schnell alles erledigen',
  '',
  '- Öl am Auto prüfen',
  '- Reifen aufpumpen lassen, falls sie zu wenig Luft haben',
  '- Karten laden',
  '',
  '> Wer früh fährt, der steht nicht im Stau und hat mehr vom ersten Tag.',
  '',
  '```sh',
  'cp karten/alt.gpx ziel/',
  '```',
  '',
  'Letzter Satz.',
  '',
].join('\n');
const MORE_NOW = [
  '# Packliste',
  '',
  '| Was | Menge | Gewicht |',
  '| --- | --- | --- |',
  '| Zelt | 1 | 2 kg |',
  '| Lampe | 3 | 200 g |',
  '',
  '## Checkliste',
  '',
  '- Öl am Auto prüfen',
  '- Luftdruck messen',
  '- Karten laden',
  '- Wasser einpacken',
  '',
  '> Morgens um fünf los.',
  '',
  '```sh',
  'cp karten/neu.gpx ziel/',
  '```',
  '',
  'Letzter Satz.',
  '',
  'Ein ganz neuer Absatz.',
  '',
].join('\n');

test.use({
  seedVault: { 'reisen.md': NOW, 'packliste.md': MORE_NOW },
  launchArgs: ['--force-device-scale-factor=1'],
  appConfig: { spellcheck: { enabled: false }, appearance: { theme: 'dark' } },
});

type Mode = 'result' | 'changes';

async function open(page: Page, file: string): Promise<Locator> {
  await page.evaluate(() => localStorage.setItem('drey.test.changes', '1'));
  await page.reload();
  await waitForStartup(page);
  await page.locator('app-dock[side="left"] .node.file', { hasText: file }).click();
  const editor = page.locator('app-editor .cm-editor').first();
  await expect(editor.locator('.lp-table table')).toBeVisible();
  return editor;
}

async function show(page: Page, before: string, mode: Mode): Promise<void> {
  await page.evaluate((detail) => document.dispatchEvent(new CustomEvent('drey-test:changes', { detail })), { before, mode });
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
    const size = page.viewportSize();
    await page.setViewportSize({ width: 1440, height: height + 130 });
    await page.waitForTimeout(400);
    await page.locator('app-editor').first().screenshot({ path: path.join(OUT, `${name}-whole.png`) });
    await page.setViewportSize(size ?? { width: 1440, height: 900 });
  }
}

const UNDO = '.cm-change-undo:not([hidden])';

test('the result has only the bars; the changes stand in the text and in the table, and one can be taken back', async ({ page, electronApp }) => {
  await sizeWindow(electronApp);
  const editor = await open(page, 'reisen.md');
  await show(page, BEFORE, 'result');
  await expect(editor.locator('.cm-change-bar:not([hidden])')).toHaveCount(6);
  await expect(editor.locator(UNDO)).toHaveCount(0);
  await expect(editor.locator('del, ins, .cm-change-box')).toHaveCount(0);
  await shot(page, 'changes-result');

  await show(page, BEFORE, 'changes');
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
});

/** The top of the row or line that is cut by the window's upper edge or starts under it. */
const topOf = (target: Locator): Promise<number> => target.evaluate((el) => el.getBoundingClientRect().top - el.closest('.cm-scroller')!.getBoundingClientRect().top);

test('switching leaves the block at the top of the window where it is, there and back', async ({ page, electronApp }) => {
  await sizeWindow(electronApp);
  const editor = await open(page, 'reisen.md');
  // A window lower than the text, so that every row can stand at its top.
  await page.evaluate(() => document.querySelector<HTMLElement>('app-editor .cm-editor')!.style.setProperty('height', '260px'));
  await show(page, BEFORE, 'result');
  const target = editor.locator('tr', { hasText: 'Lissabon' });
  await target.evaluate((el) => {
    const scroller = el.closest('.cm-scroller')!;
    scroller.scrollTop += el.getBoundingClientRect().top - scroller.getBoundingClientRect().top + 10;
  });
  await expect.poll(() => topOf(target)).toBeCloseTo(-10, 0);
  await show(page, BEFORE, 'changes');
  expect(Math.abs((await topOf(target)) + 10)).toBeLessThan(2);
  await show(page, BEFORE, 'result');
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
  await show(page, BEFORE, 'result');
  expect(await width()).toEqual(plain);
  await show(page, BEFORE, 'changes');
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

for (const theme of ['dark', 'light'] as const) {
  test.describe(theme, () => {
    test.use({ appConfig: { spellcheck: { enabled: false }, appearance: { theme } } });

    test('columns, removed rows and blocks, headings, lists, a quote and code', async ({ page, electronApp }) => {
      await sizeWindow(electronApp);
      const editor = await open(page, 'packliste.md');
      await show(page, MORE_BEFORE, 'changes');
      await expect(editor.locator('.cm-change-col-gone')).toHaveText(['Wo', 'Keller', 'Küche', 'Flur']);
      await expect(editor.locator('.cm-change-col-added')).toHaveText(['Gewicht', '2 kg', '200 g']);
      await expect(editor.locator('tr.cm-change-row-gone')).toContainText('Kocher');
      await expect(editor.locator('.cm-change-gone').first()).toHaveText('Dieser Absatz steht nicht mehr da.');
      await shot(page, `changes-more-${theme}`);
    });
  });
}
