import * as fs from 'node:fs';
import * as path from 'node:path';
import type { Page } from '@playwright/test';
import { test, expect } from './fixtures/drey';
import { MrsfSidecar, proposeTrackedChanges, writeChange } from '../shared/review';

/**
 * req-831 (board A, C, E, F, G): the comments and changes of a note stand beside its
 * text where the column has room for the lane — one card per change with its reason and its places, one per
 * comment; the text reads as it would with every change accepted (Simple markup), the pointer on a card marks
 * its places; Accept on the card puts them into the tab; the button beside the mode button counts the open cards
 * and its menu holds the three ways to show them; *Comment* on a selection opens the composer in the lane. Where
 * the column is too narrow the lane does not stand and the cards stand in the text, under their passage (req-832; the Comments panel is gone).
 */

const NOTE_PATH = 'docs/concepts/chestnut.md';

const NOTE = [
  '# Chestnut',
  '',
  '## Goal',
  '',
  "Chestnut lends the hazelnut and basket of a tree to another squirrel in the forest, for a limited time and without giving away the store. The other squirrel reads the forager map, which marks holes and receives the count.",
  '',
  '## A visit',
  '',
  "A visit starts when the owner lets a forager in and ends by a timer, when the forager's bag fills, or by a manual command. During the visit the gardener keeps the store: the forager never gets an armload, and nothing is written to the gardener's book.",
  '',
  '## What the forager sees',
  '',
  "The forager map shows the gardener's burrow as it is, in a hollow or the meadow. A timer closes the hollow at the end of a visit.",
  '',
  '## Keys',
  '',
  'A visit runs on a key that the gardener hands out and takes back. After a crash, a key may still lie on both sides. The gardener takes the key back by itself.',
  '',
].join('\n');

/** The Assistant's change of the timer, signed Pia as older files are: one call, four places (req-830). */
const PROPOSED = NOTE.replace('for a limited time', "for a limited time, ten minutes after the forager's last change")
  .replace('by a timer,', 'by a ten-minute timer,')
  .replace('A timer closes the hollow at the end of a visit.', 'The hollow closes by itself ten minutes after the visit ends.')
  .replace('takes the key back by itself.', 'takes the key back by itself, ten minutes after the last change.');
const WHY =
  'The note says a timer but never how long, and three sections read differently because of it. Ten minutes after the forager’s last change is what the first map does.';
/** The places of the change: the insertions among them replace nothing. */
const CHANGES = proposeTrackedChanges(NOTE, PROPOSED);
const PLACES = CHANGES.length;
/** A bar per changed line: places in one paragraph share its bar. */
const CHANGED_LINES = new Set(CHANGES.map((place) => NOTE.slice(0, place.from).split('\n').length)).size;
const REPLACEMENTS = CHANGES.filter((place) => !place.insertAfter && place.to > place.from).length;
/** The owner's comment, on the last clause of *A visit*. */
const QUOTE = "and nothing is written to the gardener's book";
const COMMENT = 'I added the last clause after the call with Linus: no file of the forager may land on the gardener book.';

function sidecar(): string {
  const doc = MrsfSidecar.create(NOTE_PATH);
  writeChange(doc, NOTE, proposeTrackedChanges(NOTE, PROPOSED), { author: 'Pia', why: WHY });
  // A change somebody talked about keeps its card; one nobody did is drawn in the text (`proposals.spec.ts`).
  doc.add({ id: 'r1', reply_to: doc.comments()[0]!.id, author: 'Robert', timestamp: new Date().toISOString(), text: 'Ten is fine.', resolved: false });
  const line = NOTE.split('\n').findIndex((l) => l.includes(QUOTE)) + 1;
  const column = NOTE.split('\n')[line - 1]!.indexOf(QUOTE);
  doc.add({ id: 'c1', author: 'Robert', timestamp: new Date().toISOString(), text: COMMENT, resolved: false, line, start_column: column, end_column: column + QUOTE.length, selected_text: QUOTE });
  return doc.toString();
}

/** 1680 px wide with both docks: 954 px for the document area, as the board's frame A (955). */
const WIDE = { width: 1680, height: 900 };
/** The app's own window: 1280 px, 554 for the document area — too little for text and a lane. */
const NARROW = { width: 1280, height: 800 };

test.use({
  seedVault: { [NOTE_PATH]: NOTE, [`${NOTE_PATH}.review.yaml`]: sidecar() },
  launchArgs: ['--force-device-scale-factor=1'],
});

const lane = (page: Page) => page.locator('app-editor .cm-review-lane');
const cardOf = (page: Page, text: string) => lane(page).locator('.card', { hasText: text });
/**
 * Since req-972 (milestone 869) a thread of the lane is a row of one line until a click opens it, and a change's
 * row shows its words, not its reason: the change is found by its kind, the comment by its first words.
 */
const changeCard = (page: Page) => lane(page).locator('.card.change');
const COMMENT_FIRST_WORDS = 'I added the last clause';
const button = (page: Page) => page.locator('app-editor .review-btn');

async function openNote(page: Page): Promise<void> {
  await page.setViewportSize(WIDE);
  await page.keyboard.press('Control+P');
  await page.locator('.palette input').fill('chestnut');
  await page.waitForTimeout(300);
  await page.keyboard.press('Enter');
  await expect(page.locator('app-editor .cm-content')).toContainText('Chestnut lends the hazelnut', { timeout: 20_000 });
  // The marks arrive after the text, and Simple markup's new words move the lines: measure only after them.
  await expect(page.locator('app-editor .cm-review-accepted').first()).toBeVisible({ timeout: 20_000 });
  await expect(lane(page).locator('.card')).toHaveCount(2);
}

/** Drags a mouse selection over `text` in the editor. */
async function selectInEditor(page: Page, text: string): Promise<{ x: number; y: number }> {
  const box = await page.evaluate((needle) => {
    const content = document.querySelector('app-editor .cm-content');
    const walker = document.createTreeWalker(content!, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      const at = node.textContent?.indexOf(needle) ?? -1;
      if (at !== -1) {
        // The passage may stand below the fold (an open card in the text pushes it down): bring it into view first.
        node.parentElement?.scrollIntoView({ block: 'center' });
        const range = document.createRange();
        range.setStart(node, at);
        range.setEnd(node, at + needle.length);
        const rects = range.getClientRects();
        const first = rects[0];
        const last = rects[rects.length - 1];
        return { x1: first.left + 1, y1: first.top + first.height / 2, x2: last.right - 1, y2: last.top + last.height / 2 };
      }
    }
    return null;
  }, text);
  expect(box).not.toBeNull();
  await page.mouse.move(box!.x1, box!.y1);
  await page.mouse.down();
  await page.mouse.move(box!.x2, box!.y2, { steps: 8 });
  await page.mouse.up();
  // A point inside the selected words: the selection layer's rectangles need not stand where the text does.
  return { x: box!.x1 + 8, y: box!.y1 };
}

test('the lane stands beside the text: one card per change and per comment, the text reads as accepted, the count is on the button', async ({ page }) => {
  test.setTimeout(120_000);
  await openNote(page);
  await expect(lane(page)).toBeVisible({ timeout: 20_000 });
  await expect(lane(page).locator('.card')).toHaveCount(2);
  const change = changeCard(page);
  await expect(change).toHaveClass(/fold/);
  await expect(change).toContainText('Change');
  await expect(change).toContainText('Pia');
  await expect(cardOf(page, COMMENT_FIRST_WORDS)).toContainText('Comment');
  // A bar per changed line, a dot for the comment, the cards to the right of the margin.
  await expect(lane(page).locator('.cm-review-bar')).toHaveCount(CHANGED_LINES);
  await expect(lane(page).locator('.cm-review-dot')).toHaveCount(1);
  // Simple markup: the new words plain in the text, nothing struck, a comment a hairline.
  await expect(page.locator('app-editor .cm-review-accepted', { hasText: 'ten-minute' })).toBeVisible();
  await expect(page.locator('app-editor .cm-review-delete')).toHaveCount(0);
  await expect(page.locator('app-editor .cm-review-mark.cm-review-simple')).toHaveCount(1);
  // The button beside the mode button: the count of the open cards, the state in its title.
  await expect(button(page)).toBeVisible();
  await expect(button(page).locator('.cnt')).toHaveText('2');
  await expect(button(page)).toHaveAttribute('title', 'Comments and changes: Simple markup · 2 open');
  // Nothing floats in the text: the card has the actions.
  await expect(page.locator('.cm-review-tb')).toHaveCount(0);
  // A click opens the row: the reason the model gave and the number of places stand in the open card; its
  // change is then the active one and shows as a change in the text, not as accepted (milestone 869).
  await change.click();
  await expect(change).not.toHaveClass(/fold/);
  await expect(change).toContainText('The note says a timer');
  await expect(change).toContainText(`${PLACES} places`);
  await expect(page.locator('app-editor .cm-review-accepted', { hasText: 'ten-minute' })).toHaveCount(0);
});

test('the pointer on a card marks its places in the text; Accept puts every place into the note at once', async ({ page, vaultDir }) => {
  test.setTimeout(120_000);
  await openNote(page);
  const change = changeCard(page);
  // The change's own places are framed while its card is under the pointer, and no line of the text moves.
  // The cards may still move to their lines after the note opened, away from a pointer that came too early.
  const height = (): Promise<number> => page.locator('app-editor .cm-content').evaluate((el) => el.getBoundingClientRect().height);
  await expect(async () => {
    await page.mouse.move(5, 5);
    const before = await height();
    await change.hover();
    await expect(page.locator('app-editor .cm-review-hovered', { hasText: 'ten-minute' })).toBeVisible({ timeout: 1_000 });
    expect(await height()).toBe(before);
  }).toPass({ timeout: 20_000 });
  await expect(page.locator('app-editor .cm-review-delete')).toHaveCount(0);
  // The row opens by a click, and the text shows the old words struck beside the new; the places open in the card: a row per place.
  await change.click();
  await expect(page.locator('app-editor .cm-review-delete', { hasText: 'a timer' })).toBeVisible();
  await expect(page.locator('app-editor .cm-review-insert.cm-review-tracked', { hasText: 'ten-minute' })).toBeVisible();
  await change.locator('.pls').click();
  await expect(change.locator('.plo')).toHaveCount(PLACES);
  await change.locator('button[aria-label="Accept"]').click();
  await expect(changeCard(page)).toHaveCount(0);
  await expect(page.locator('app-editor .cm-review-accepted')).toHaveCount(0);
  await expect(page.locator('app-editor .cm-review-delete')).toHaveCount(0);
  const text = await page.locator('app-editor .cm-content').innerText();
  expect(text).toContain('by a ten-minute timer');
  expect(text).toContain("ten minutes after the forager's last change");
  await expect.poll(() => fs.readFileSync(path.join(vaultDir, NOTE_PATH), 'utf-8')).toBe(PROPOSED);
  await expect
    .poll(() => readSidecar(vaultDir))
    .toContain('x_drey_outcome: accepted');
  await expect(button(page).locator('.cnt')).toHaveText('1');
});

test('the text keeps its place and its width when the note grows past the window', async ({ page }) => {
  test.setTimeout(120_000);
  await openNote(page);
  const column = (): Promise<{ x: number; width: number; scrolls: boolean }> =>
    page.locator('app-editor .cm-content').evaluate((el) => {
      const { x, width } = el.getBoundingClientRect();
      const scroller = el.closest('.cm-scroller')!;
      return { x, width, scrolls: scroller.scrollHeight > scroller.clientHeight };
    });
  const before = await column();
  expect(before.scrolls).toBe(false);
  await page.locator('app-editor .cm-content').press('Control+End');
  await page.keyboard.type('\n'.repeat(20));
  await expect.poll(async () => (await column()).scrolls).toBe(true);
  expect(await column()).toEqual({ ...before, scrolls: true });
});

test('the menu: All markup shows what moved, Hidden shows nothing and keeps the count, Simple markup is the default again', async ({ page }) => {
  test.setTimeout(120_000);
  await openNote(page);
  await button(page).click();
  const menu = page.locator('app-editor .menu');
  await expect(menu).toBeVisible();
  await expect(menu.locator('button')).toHaveText(['Simple markup', 'All markup', 'Hidden', 'Show resolved', 'Expand all cards', 'Accept all', 'Reject all']);
  const radios = menu.locator('[role="menuitemradio"]');
  for (const [index, checked] of ['true', 'false', 'false'].entries()) {
    await expect(radios.nth(index)).toHaveAttribute('aria-checked', checked);
  }
  await menu.locator('button', { hasText: 'All markup' }).click();
  await expect(page.locator('app-editor .cm-review-delete.cm-review-tracked')).toHaveCount(REPLACEMENTS);
  await expect(page.locator('app-editor .cm-review-mark:not(.cm-review-simple)')).toHaveCount(1);
  await expect(button(page)).toHaveAttribute('title', 'Comments and changes: All markup · 2 open');
  // Kept for the machine.
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('drey.editor') ?? '{}'))).toMatchObject({ reviewMarkup: 'all' });
  await button(page).click();
  await menu.locator('button', { hasText: 'Hidden' }).click();
  await expect(lane(page)).toBeHidden();
  await expect(page.locator('app-editor .cm-review-mark, app-editor [data-review-id]')).toHaveCount(0);
  await expect(button(page).locator('.cnt')).toHaveText('2');
  await button(page).click();
  await menu.locator('button', { hasText: 'Simple markup' }).click();
  await expect(lane(page)).toBeVisible();
  // The cards come back with the lane.
  await expect(lane(page).locator('.card')).toHaveCount(2);
  await expect(page.locator('app-editor .cm-review-accepted')).toHaveCount(PLACES);
});

test('Comment on a selection opens the composer in the lane at the passage; no panel opens', async ({ page, vaultDir }) => {
  test.setTimeout(120_000);
  await openNote(page);
  const inside = await selectInEditor(page, 'After a crash, a key may still lie on both sides.');
  await page.mouse.click(inside.x, inside.y, { button: 'right' });
  const row = page.locator('app-editor-context-menu .ctx-menu > button', { hasText: 'Comment' });
  await expect(row).toBeVisible();
  await row.click();
  const field = lane(page).locator('.card.composer textarea');
  await expect(field).toBeFocused();
  await field.fill('Who wins after a crash?');
  await field.press('Enter');
  await expect(cardOf(page, 'Who wins after a crash?')).toBeVisible();
  await expect(lane(page).locator('.card')).toHaveCount(3);
  await expect(button(page).locator('.cnt')).toHaveText('3');
  await expect
    .poll(() => readSidecar(vaultDir))
    .toContain('selected_text: After a crash, a key may still lie on both sides');
  // The Comments panel is gone (req-832): nothing opened beside the text.
  await expect(page.locator('app-comments-panel')).toHaveCount(0);
});

test('Resolve on a comment’s card closes it; Show resolved brings it back, quiet, at its place', async ({ page }) => {
  test.setTimeout(120_000);
  await openNote(page);
  const comment = cardOf(page, COMMENT_FIRST_WORDS);
  // Resolve is on the open card; the row opens by a click.
  await comment.click();
  await comment.hover();
  await comment.locator('button[aria-label="Resolve"]').click();
  await expect(comment).toHaveCount(0);
  await button(page).click();
  await page.locator('app-editor .menu button', { hasText: 'Show resolved' }).click();
  await expect(cardOf(page, COMMENT_FIRST_WORDS)).toHaveClass(/done/);
  await cardOf(page, COMMENT_FIRST_WORDS).click();
  await expect(cardOf(page, COMMENT_FIRST_WORDS)).toContainText('Resolved');
});

test('a narrow column has no lane: the cards stand in the text under their passage, and Comment opens the composer there', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize(NARROW);
  await page.keyboard.press('Control+P');
  await page.locator('.palette input').fill('chestnut');
  await page.waitForTimeout(300);
  await page.keyboard.press('Enter');
  await expect(page.locator('app-editor .cm-content')).toContainText('Chestnut lends the hazelnut', { timeout: 20_000 });
  await expect(lane(page)).toBeHidden();
  await expect(button(page).locator('.cnt')).toHaveText('2');
  await expect(page.locator('app-editor .cm-review-accepted').first()).toBeVisible();
  // The cards stand in the text (req-832): one block widget per passage, the bars and dots in the left margin.
  const inline = page.locator('app-editor .cm-review-inline app-review-card.inline');
  await expect(inline).toHaveCount(2);
  await expect(page.locator('app-editor .cm-review-inline-margin .cm-review-bar').first()).toBeVisible();
  await expect(page.locator('app-editor .cm-review-inline-margin .cm-review-dot')).toHaveCount(1);
  // The open card is the active one (req-832, milestone 761) and nothing is active until a click (D-278, milestone
  // 866): both stand as rows (icon, kind, author, first words). A click on a row opens it; a click on the other row
  // opens that one and folds the first.
  const row = page.locator('app-editor app-review-card.inline.fold');
  const open = page.locator('app-editor app-review-card.inline:not(.fold)');
  await expect(row).toHaveCount(2);
  await expect(open).toHaveCount(0);
  await row.first().click();
  await expect(row).toHaveCount(1);
  await expect(open).toHaveCount(1);
  const was = await open.innerText();
  await row.click();
  await expect(row).toHaveCount(1);
  await expect(open).toHaveCount(1);
  // The open card swaps its text after the click, not with it.
  await expect.poll(() => open.innerText()).not.toBe(was);
  await expect(page.locator('app-comments-panel')).toHaveCount(0);
  const inside = await selectInEditor(page, 'After a crash, a key may still lie on both sides.');
  await page.mouse.click(inside.x, inside.y, { button: 'right' });
  await page.locator('app-editor-context-menu .ctx-menu > button', { hasText: 'Comment' }).click();
  await expect(page.locator('app-editor .cm-review-inline app-review-card.composer textarea.field')).toBeFocused({ timeout: 20_000 });
});

/** The note's sidecar as it stands on disk, for `expect.poll` to read again and again. */
function readSidecar(vaultDir: string): string {
  try {
    return fs.readFileSync(path.join(vaultDir, `${NOTE_PATH}.review.yaml`), 'utf-8');
  } catch {
    return '';
  }
}
