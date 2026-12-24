import { test, expect, type Page } from './fixtures/drey';
import { expectActiveNote } from './fixtures/active-note';
import { setEditorMode } from './fixtures/editor-mode';

/**
 * req-427: every body line has the same height, so typing the first character into an empty line never moves
 * the lines below. Since milestone 890 (req-989, its rhythm in `live-preview/rhythm.ts`) a blank row is not a
 * text row's height by design: 16 px in Live Preview, always, so the text does not jump as the caret moves;
 * the reading view draws the 14 px gap between blocks; Source keeps every row the same. What stays is that a
 * row of text is as high as any other, whatever inline construct it holds.
 */

const NOTE = ['First line of text', '', 'Third line of text', '', 'Fifth line with **bold**, `code` and a [[Link]]', ''].join('\n');

/** One inline construct per line: none of them may make its line higher than a plain one. */
const INLINE = [
  'Plain text',
  'Some **bold** text',
  'Some *italic* text',
  'Some `inline code` text',
  'A [[Link]] here',
  'A #tag here',
  'An emoji 🙂 here',
  'Some ==marked== text',
  'Math $a^2$ here',
  'A [link](https://example.com) here',
  'Umlaute äöü ß',
  '',
].join('\n');

test.use({
  seedVault: { 'Lines.md': NOTE, 'Inline.md': INLINE, 'Link.md': '# Link\n' },
  appConfig: { plugins: { disabled: ['sample', 'tickets'] } },
});

async function openNote(page: Page): Promise<void> {
  await page.locator('app-dock[side="left"] .node.file', { hasText: 'Lines.md' }).click();
  await expectActiveNote(page, 'Lines.md');
}

/** The height of each of the first five lines, and their CSS line metrics. */
async function lineHeights(page: Page): Promise<{ heights: number[]; detail: string[] }> {
  return page.evaluate(() => {
    const lines = [...document.querySelectorAll<HTMLElement>('app-editor .cm-content > .cm-line')].slice(0, 5);
    return {
      heights: lines.map((line) => Math.round(line.getBoundingClientRect().height * 100) / 100),
      detail: lines.map((line) => {
        const cs = getComputedStyle(line);
        return `${line.className} | ${cs.fontSize}/${cs.lineHeight} ${cs.fontFamily} | ${line.innerHTML.slice(0, 120)}`;
      }),
    };
  });
}

/** The height of a blank body row per mode, `null` where it is a text row's own. */
const BLANK_ROW_PX = { live: 16, view: 14, source: null } as const;

for (const mode of ['live', 'view', 'source'] as const) {
  test(`a blank body row has its mode's fixed height and the text rows are one height in ${mode}`, async ({ page }) => {
    await openNote(page);
    await setEditorMode(page.locator('app-editor').first(), mode);
    await page.waitForTimeout(200);
    const { heights, detail } = await lineHeights(page);
    const text = heights[0];
    const blank = BLANK_ROW_PX[mode] ?? text;
    expect(heights, detail.join('\n')).toEqual([text, blank, text, blank, text]);
  });
}

test('typing into an empty line leaves the next line where it was', async ({ page }) => {
  await openNote(page);
  await setEditorMode(page.locator('app-editor').first(), 'live');
  const third = page.locator('app-editor .cm-content > .cm-line').nth(2);
  // Measured once the caret is in the line: right after the mode switch the editor was still settling, 35 px
  // lower, and that move was taken for the typing's (req-980).
  await page.locator('app-editor .cm-content > .cm-line').nth(1).click();
  const before = (await third.boundingBox())!.y;
  await page.keyboard.type('x');
  await page.waitForTimeout(100);
  expect((await third.boundingBox())!.y).toBe(before);
});

for (const mode of ['live', 'view', 'source'] as const) {
  test(`no inline construct makes its line higher in ${mode}`, async ({ page }) => {
    await page.locator('app-dock[side="left"] .node.file', { hasText: 'Inline.md' }).click();
    await expectActiveNote(page, 'Inline.md');
    await setEditorMode(page.locator('app-editor').first(), mode);
    await page.waitForTimeout(300);
    const rows = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('app-editor .cm-content > .cm-line')].slice(0, 11).map((line) => ({
        text: line.textContent ?? '',
        height: Math.round(line.getBoundingClientRect().height * 100) / 100,
      })),
    );
    const plain = rows[0]!.height;
    expect(rows.filter((row) => row.height !== plain).map((row) => `${row.text}: ${row.height}`), `plain ${plain}`).toEqual([]);
  });
}
