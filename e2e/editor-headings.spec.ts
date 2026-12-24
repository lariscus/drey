import * as path from 'node:path';
import type { Page } from '@playwright/test';
import { test, expect } from './fixtures/drey';
import { expectActiveNote } from './fixtures/active-note';
import { setEditorMode } from './fixtures/editor-mode';
import { OUT, ensureOut } from './fixtures/fidelity-desk';

/**
 * Headings in the built app since milestone 890 (req-989, which replaced option C of req-488 and the polish
 * pass of req-726): 26, 21 and 18 px at the default 16 for H1 to H3 (1.625, 1.3125 and 1.125 em), weight 600,
 * all in the heading ink; the content text size is a Settings -> Appearance choice that moves the editor and
 * the chat transcript and leaves the chrome alone. With `DREY_FIDELITY_SHOTS=1` it writes `test-results/fidelity/EditorHeadings.16.png`.
 */

const SHOTS = !!process.env['DREY_FIDELITY_SHOTS'];
const NOTE_PATH = 'Headings.md';
const NOTE = [
  '# Notes',
  '',
  '## Meeting: Weekly sync',
  '',
  'The client wants the design by Friday; the budget is still open.',
  '',
  '### Open points',
  '',
  '- Two dates clash with team events.',
  '',
].join('\n');

test.use({
  seedVault: { [NOTE_PATH]: NOTE },
  appConfig: { plugins: { disabled: ['sample', 'tickets'] }, spellcheck: { enabled: false } },
});

const line = (page: Page, needle: string) => page.locator('app-editor .cm-content > .cm-line', { hasText: needle }).first();

/** The computed font size, weight and colour of the innermost span holding `needle`. */
async function textStyle(page: Page, needle: string): Promise<{ size: string; weight: string; colour: string }> {
  return line(page, needle).evaluate((el, text) => {
    const spans = [...el.querySelectorAll('span')].filter((s) => s.textContent?.includes(text));
    const s = getComputedStyle(spans[spans.length - 1] ?? el);
    return { size: s.fontSize, weight: s.fontWeight, colour: s.color };
  }, needle);
}

async function inkOf(page: Page, token: string): Promise<string> {
  return page.evaluate((name) => {
    const probe = document.createElement('span');
    probe.style.color = `var(${name})`;
    document.body.appendChild(probe);
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return colour;
  }, token);
}

async function openNote(page: Page): Promise<void> {
  await page.locator('app-dock[side="left"] .node.file', { hasText: NOTE_PATH }).click();
  const editor = page.locator('app-editor').first();
  await expectActiveNote(page, NOTE_PATH);
  await setEditorMode(editor, 'live');
  await line(page, 'Two dates').click();
}

test('headings are 26, 21 and 18 px at the default size, weight 600, in the heading ink (req-989)', async ({ page }) => {
  await openNote(page);
  const ink = await inkOf(page, '--text-heading');
  const h1 = await textStyle(page, 'Notes');
  expect(h1).toMatchObject({ size: '26px', weight: '600' });
  expect(h1.colour).toBe(ink);
  const h2 = await textStyle(page, 'Meeting');
  expect(h2).toMatchObject({ size: '21px', weight: '600' });
  expect(h2.colour).toBe(ink);
  const h3 = await textStyle(page, 'Open points');
  expect(h3).toMatchObject({ size: '18px', weight: '600' });
  expect(h3.colour).toBe(ink);
  expect(await textStyle(page, 'The client')).toMatchObject({ size: '16px', weight: '400' });
  if (SHOTS) {
    ensureOut();
    await page.locator('app-editor .cm-scroller').screenshot({ path: path.join(OUT, 'EditorHeadings.16.png') });
  }
});

test('the text size in Settings -> Appearance moves the content, not the chrome', async ({ page }) => {
  await openNote(page);
  const chromeBefore = await page.locator('app-editor .chrome .path').evaluate((el) => getComputedStyle(el).fontSize);
  await page.keyboard.press('Control+,');
  await page.locator('app-settings .category', { hasText: 'Appearance' }).click();
  const group = page.locator('app-settings-appearance .segmented[aria-label="Text size"]');
  await expect(group.locator('button')).toHaveText(['14', '15', '16', '17']);
  await group.locator('button', { hasText: '17' }).click();
  await expect(group.locator('button', { hasText: '17' })).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => document.documentElement.style.getPropertyValue('--content-size'))).toBe('17px');
  // Back to the note: its tab is still open beside Settings.
  await page.locator('app-dock[side="left"] .node.file', { hasText: NOTE_PATH }).click();
  await expect(line(page, 'The client')).toBeVisible();
  expect(await textStyle(page, 'The client')).toMatchObject({ size: '17px' });
  // The headings are `em` steps off the text size: 1.625 and 1.3125 times 17.
  expect(await textStyle(page, 'Notes')).toMatchObject({ size: '27.625px' });
  expect(await textStyle(page, 'Meeting')).toMatchObject({ size: '22.3125px' });
  expect(await page.locator('app-editor .chrome .path').evaluate((el) => getComputedStyle(el).fontSize)).toBe(chromeBefore);
});
