import * as path from 'node:path';
import type { Page } from '@playwright/test';
import { test, expect } from './fixtures/drey';
import { expectActiveNote } from './fixtures/active-note';
import { setEditorMode } from './fixtures/editor-mode';
import { OUT, ensureOut } from './fixtures/fidelity-desk';

/**
 * Editor reading (req-472 to req-474) measured in the built app: list text in the body ink, the bullet a quiet 6 px dot in a 24 px
 * column per level, the drawn 16 px task box centred on the line, the `📅` date and the priority
 * as badges (raw with the caret on the line and in Source mode), headings 600, the quote upright
 * sans with its neutral bar. With `DREY_FIDELITY_SHOTS=1` it also writes
 * `test-results/fidelity/EditorReading.live.png`.
 */

const SHOTS = !!process.env['DREY_FIDELITY_SHOTS'];

const pad = (n: number): string => String(n).padStart(2, '0');
const now = new Date();
const TODAY = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
const NOTE_PATH = 'Weekly sync.md';
const NOTE = [
  '# Notes',
  '',
  '## Meeting: Weekly sync',
  '',
  '**Attendees:** Anna, Tom, me',
  '',
  '- The client wants to see the design by Friday.',
  '- The budget for the next event is still open.',
  '  - Two dates clash with team events.',
  '- A new member introduces herself next week, together with a short look at the season ahead and the plans for the club.',
  '',
  '> Keep the summary short; the details live in the ticket.',
  '',
  '- [x] Collect feedback from marketing',
  '- [ ] Update the sprint tickets 📅 2099-11-25 ⏫',
  `- [ ] Send the minutes to everyone 📅 ${TODAY}`,
  '',
  '## Topic: Sailing #sailing',
  '',
  'Wind from the south-west, four to five Beaufort — good conditions for the weekend. The jib has a small tear and needs a repair before the next race.',
  '',
].join('\n');

test.use({
  seedVault: { [NOTE_PATH]: NOTE },
  launchArgs: ['--force-device-scale-factor=1'],
  appConfig: { plugins: { disabled: ['sample', 'tickets'] }, spellcheck: { enabled: false } },
});

/** The `.cm-line` whose text contains `needle`. */
const line = (page: Page, needle: string) => page.locator('app-editor .cm-content > .cm-line', { hasText: needle }).first();

/** Left edge of the first text character of `needle` in its line (the hanging text edge). */
async function textLeft(page: Page, needle: string): Promise<number> {
  return page.evaluate((text) => {
    for (const row of document.querySelectorAll('app-editor .cm-content > .cm-line')) {
      const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode() as Text | null; node !== null; node = walker.nextNode() as Text | null) {
        const at = node.data.indexOf(text);
        if (at !== -1) {
          const range = document.createRange();
          range.setStart(node, at);
          range.setEnd(node, at + 1);
          return range.getBoundingClientRect().left;
        }
      }
    }
    return NaN;
  }, needle);
}

/** Clicks just inside the first character of `needle`: the caret lands in that text. */
async function clickText(page: Page, needle: string): Promise<void> {
  // Wait for the line itself: a one-shot measure throws while the note is still being opened.
  await expect(line(page, needle)).toBeVisible();
  const x = await textLeft(page, needle);
  const y = await page.evaluate((text) => {
    const row = [...document.querySelectorAll('app-editor .cm-content > .cm-line')].find((l) => l.textContent?.includes(text));
    const r = row!.getBoundingClientRect();
    return r.top + Math.min(r.height, 24) / 2;
  }, needle);
  await page.mouse.click(x + 2, y);
}

test('editor reading: lists, bullets, the task box, badges, headings and the quote', async ({ page }) => {
  test.setTimeout(120_000);
  // No window resize: the fixture's window size is enough for the column, and a resize can take the
  // focus gate of Live Preview (req-453) down, so the caret would reveal nothing.
  await page.locator('app-dock[side="left"] .node.file', { hasText: NOTE_PATH }).click();
  const editor = page.locator('app-editor').first();
  // The daily note of start-up already shows a `.cm-content`: wait for THIS note's tab, not for any editor.
  await expectActiveNote(page, NOTE_PATH);
  await setEditorMode(editor, 'live');
  // The caret on plain text near the top: nothing measured is revealed. (A click on the text, not the
  // middle of the content: that lands on a badge or empty space.)
  await clickText(page, 'Anna');
  await expect(editor.locator('.task-badge')).toHaveCount(3);

  // 1 — a list item reads in the paragraph's ink.
  const ink = (needle: string) => line(page, needle).evaluate((el) => getComputedStyle(el.querySelector('span') ?? el).color);
  const paragraphInk = await line(page, 'Wind from').evaluate((el) => getComputedStyle(el).color);
  expect(await ink('The client wants')).toBe(paragraphInk);

  // 2 — the bullet: a 6 px dot in the faint ink; text at +24 px per level, wrapped rows under the text.
  const dot = await line(page, 'The client wants').locator('.lp-bullet').evaluate((el) => {
    const s = getComputedStyle(el, '::before');
    return { w: s.width, h: s.height, bg: s.backgroundColor, box: el.getBoundingClientRect().width };
  });
  expect(dot).toMatchObject({ w: '6px', h: '6px', box: 24 });
  const faint = await page.evaluate(() => {
    const probe = document.createElement('span');
    probe.style.color = 'var(--text-4)';
    document.body.appendChild(probe);
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return colour;
  });
  expect(dot.bg).toBe(faint);
  const edge = await textLeft(page, 'Attendees');
  expect(Math.round((await textLeft(page, 'The client')) - edge)).toBe(24);
  expect(Math.round((await textLeft(page, 'Two dates')) - edge)).toBe(48);
  expect(Math.round((await textLeft(page, 'Collect feedback')) - edge)).toBe(24);
  // A wrapped item: its last row starts under the text, not under the bullet.
  const wrapped = await line(page, 'A new member').evaluate((el) => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const last = [...(function* () {
      for (let n = walker.nextNode(); n !== null; n = walker.nextNode()) yield n as Text;
    })()].pop()!;
    const range = document.createRange();
    range.setStart(last, last.data.length - 1);
    range.setEnd(last, last.data.length);
    const end = range.getBoundingClientRect();
    return { lineTop: el.getBoundingClientRect().top, endTop: end.top };
  });
  expect(wrapped.endTop - wrapped.lineTop).toBeGreaterThan(20);
  const lastRowLeft = await page.evaluate(() => {
    const el = [...document.querySelectorAll('app-editor .cm-content > .cm-line')].find((l) => l.textContent?.includes('A new member'))!;
    const range = document.createRange();
    range.selectNodeContents(el);
    const rects = [...range.getClientRects()];
    const lastTop = Math.max(...rects.map((r) => Math.round(r.top)));
    return Math.min(...rects.filter((r) => Math.round(r.top) === lastTop).map((r) => r.left));
  });
  expect(Math.round(lastRowLeft - edge)).toBe(24);

  // 3 — the drawn box: 16 px, centred on the 24 px line; checked is the fill, not the accent.
  const box = await line(page, 'Update the sprint').evaluate((el) => {
    const b = el.querySelector('.lp-task .check-box')!.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    return { w: b.width, h: b.height, centre: b.top + b.height / 2 - (r.top + (r.height - parseFloat(getComputedStyle(el).paddingBottom)) / 2) };
  });
  expect(box).toMatchObject({ w: 16, h: 16 });
  expect(Math.abs(box.centre)).toBeLessThanOrEqual(1);
  const checked = await line(page, 'Collect feedback').locator('.check-box').evaluate((el) => el.getAttribute('style') ?? '');
  expect(checked).toContain('--success');
  expect(checked).not.toContain('accent');

  // 4 — the badges: a short date, Today, the priority; raw with the caret on the line; raw in Source mode.
  await expect(line(page, 'Update the sprint').locator('.task-badge')).toHaveText(['Nov 25, 2099', 'High']);
  await expect(line(page, 'Send the minutes').locator('.task-badge.today')).toHaveText('Today');
  if (SHOTS) {
    ensureOut();
    await editor.locator('.cm-scroller').screenshot({ path: path.join(OUT, 'EditorReading.live.png') });
  }
  // A fresh focus first: the editor took the focus while the note opened, before Live Preview's
  // focus gate (req-453) heard of it, and the gate only learns on the next focus change.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await expect(editor.locator('.cm-editor')).not.toHaveClass(/cm-focused/);
  await page.waitForTimeout(100);
  await clickText(page, 'sprint');
  await expect(line(page, 'Update the sprint')).toHaveClass(/lp-li-raw/);
  await expect(line(page, 'Update the sprint').locator('.task-badge')).toHaveCount(0);
  await expect(line(page, 'Update the sprint')).toContainText('📅 2099-11-25 ⏫');

  // The caret on a nested bullet: the raw `  - ` holds the column, the text does not move.
  const before = await textLeft(page, 'Two dates');
  await clickText(page, 'clash');
  await expect(line(page, 'Two dates')).toHaveClass(/lp-li-raw/);
  expect(Math.abs((await textLeft(page, 'Two dates')) - before)).toBeLessThanOrEqual(1);

  // 5 — headings 600; 6 — the quote upright in the sans, with its neutral bar.
  const headingWeight = await line(page, 'Meeting: Weekly').evaluate((el) => {
    const spans = [...el.querySelectorAll('span')].filter((s) => s.textContent?.includes('Meeting'));
    return getComputedStyle(spans[spans.length - 1] ?? el).fontWeight;
  });
  expect(headingWeight).toBe('600');
  const quote = await line(page, 'Keep the summary').evaluate((el) => {
    const s = getComputedStyle(el);
    return { style: s.fontStyle, family: s.fontFamily, bar: s.borderLeftWidth };
  });
  expect(quote.style).toBe('normal');
  expect(quote.family).not.toContain('Newsreader');
  expect(quote.bar).toBe('2px');

  await setEditorMode(editor, 'source');
  await expect(editor.locator('.task-badge')).toHaveCount(0);
  await expect(line(page, 'Update the sprint')).toContainText('📅 2099-11-25 ⏫');
});
