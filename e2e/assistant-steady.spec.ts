import { test, expect, type Page } from './fixtures/drey';
import { expectActiveNote } from './fixtures/active-note';

/**
 * req-443 in the running app: the Details of a finished turn open without moving or
 * clipping anything; the composer's icons keep their place while the model picker is missing (a
 * persona's models load late); the readable column is 720 px in the editor (req-728) and 80
 * characters in the transcript.
 */
const CHAT = [
  '---',
  'kind: chat',
  'note: v-main::notiz.md',
  'title: Steady chat',
  'updated: 2026-11-21T10:05:00',
  '---',
  '',
  '## User — 2026-11-21T10:04:00',
  '',
  'Summarize the note.',
  '',
  '## Assistant — 2026-11-21T10:05:00',
  '<!-- drey: {"durationMs":3000,"model":"glm-5.3-flash","usage":{"inputTokens":1200,"outputTokens":80,"rounds":1}} -->',
  '',
  'It says the loop starts when the player launches the ball.',
  '',
].join('\n');
const NOTE = ['# Note', '', 'The loop starts when the player launches the ball. '.repeat(12), ''].join('\n');

test.use({
  seedVault: { 'notiz.md': NOTE, 'chats/2026/11/steady.md': CHAT },
  appConfig: { spellcheck: { enabled: false } },
});

async function openNote(page: Page): Promise<void> {
  await page.locator('app-dock[side="left"] .node.file', { hasText: 'notiz.md' }).click();
  await expectActiveNote(page, 'notiz.md');
}

async function openAssistant(page: Page): Promise<void> {
  const button = page.locator('app-dock[side="right"] app-dock-strip button[data-widget="assistant"]');
  if ((await button.getAttribute('aria-pressed')) !== 'true') {
    await button.click();
  }
  await expect(page.locator('.assistant-panel .assistant-composer')).toBeVisible();
}

const boxOf = (page: Page, selector: string): Promise<{ x: number; y: number; width: number; height: number } | null> =>
  page.locator(selector).last().boundingBox();

test('the Details of a finished turn open over the transcript by a click: nothing moves, nothing is cut', async ({ page }) => {
  await openNote(page);
  await openAssistant(page);
  await page.locator('.chat-switch').click();
  await page.locator('.assistant-panel .assistant-chatlist-row', { hasText: 'Steady chat' }).click();
  const details = page.locator('.assistant-thread .tx-details').last();
  await expect(details).toBeAttached();
  // Measure where click() will find it: Playwright scrolls a target into view first.
  await details.scrollIntoViewIfNeeded();
  await page.locator('.assistant-thread .tx-answer .tx-reply').last().hover();
  await page.waitForTimeout(200);
  const reply = '.assistant-thread .tx-answer';
  // The reply's buttons (req-452: no rule between turns any more).
  const rule = '.assistant-thread .tx-answer .tx-actions';
  const before = { reply: await boxOf(page, reply), rule: await boxOf(page, rule) };

  await details.click();
  await expect(details).toHaveAttribute('aria-expanded', 'true');
  const card = page.locator('body > .usage-record');
  await expect(card).toBeVisible();
  await expect(card).toContainText('glm-5.3-flash');
  await page.waitForTimeout(300);
  expect({ reply: await boxOf(page, reply), rule: await boxOf(page, rule) }).toEqual(before);
  // Never cut: an overlay of the page (not inside the scroller), the whole card in the window.
  expect(await card.evaluate((node) => getComputedStyle(node).position)).toBe('fixed');
  const view = page.viewportSize() ?? (await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight })));
  const shown = (await card.boundingBox())!;
  expect(shown.y).toBeGreaterThanOrEqual(0);
  expect(shown.y + shown.height).toBeLessThanOrEqual(view.height);
  expect(shown.x + shown.width).toBeLessThanOrEqual(view.width);

  await expect(card).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(card).toHaveCount(0);
  await expect(details).toBeFocused();
  await expect(details).toHaveAttribute('aria-expanded', 'false');
});

test('the composer icons keep their x while the model picker is missing', async ({ page }) => {
  await openNote(page);
  await openAssistant(page);
  const xs = (): Promise<number[]> =>
    page.locator('.assistant-composer .composer-meta > button:not([hidden])').evaluateAll((buttons) =>
      buttons.filter((b) => !b.classList.contains('model-btn')).map((b) => Math.round(b.getBoundingClientRect().left)),
    );
  const shown = await xs();
  // A persona's models arrive late: until then the picker is hidden (composer.ts render()).
  await page.locator('.assistant-composer .model-btn').evaluate((button) => {
    (button as HTMLButtonElement).hidden = true;
  });
  expect(await xs()).toEqual(shown);
});

test('the readable column is 600 px in the editor and 80 characters in the transcript (req-989, req-443)', async ({ page }) => {
  await openNote(page);
  await openAssistant(page);
  const measure = (selector: string): Promise<{ max: number; ch80: number }> =>
    page.locator(selector).first().evaluate((node) => {
      const probe = document.createElement('span');
      probe.style.cssText = 'position:absolute;visibility:hidden;width:80ch';
      node.appendChild(probe);
      const ch80 = probe.getBoundingClientRect().width;
      probe.remove();
      const style = getComputedStyle(node);
      return { max: parseFloat(style.maxWidth) - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight), ch80 };
    });
  // A note's text column is 37.5em, 600 px at the default size (milestone 890, req-989; 720 before); the chat's stays at 80 characters, measured in its own font.
  expect(Math.abs((await measure('app-editor .cm-content')).max - 600)).toBeLessThan(1);
  const column = await measure('.assistant-thread .tx-column');
  expect(Math.abs(column.max - column.ch80)).toBeLessThan(1);
});
