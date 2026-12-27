import fs from 'node:fs';
import path from 'node:path';
import { test, expect, type Page, reloadApp } from './fixtures/drey';
import { showDockPanel } from './fixtures/dock-panel';
import { arrangeDocks } from './fixtures/fidelity-desk';
import { viewSwitcher } from './fixtures/view-switcher';

/**
 * req-808 and req-809 (owner requests 2026-12-10) in the built app, on a chat note seeded with both:
 *
 * - req-808: an address on the web in an answer is a link — a Markdown link and a bare one, underscores and a
 *   parenthesis in the address kept — in the wikilinks' colour, and a click hands it to the base's one door for the
 *   browser (`window.dreyApi.openExternal`, stubbed here so nothing opens).
 * - req-809: the chat has no time column; a message shows its clock first in the line under it, and only while the
 *   pointer rests on the message.
 *
 * With `DREY_BOARD_OUT=<folder>` the row's shots are written, Dark and Light. No model runs; the fixture is English.
 */
const OUT = process.env['DREY_BOARD_OUT'] ?? '';

const pad = (n: number): string => String(n).padStart(2, '0');
const now = new Date();
const DAY = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
const ASKED = `${DAY}T11:02:00`;
const ANSWERED = `${DAY}T11:02:31`;
const CLOCK = '11:02';

const I3 = 'https://i3wm.org/docs/userguide.html';
const WIKI = 'https://en.wikipedia.org/wiki/Tiling_window_manager';
const ANSWER = `In the wild: [i3's assign rule](${I3}) does this on Linux; on macOS read ${WIKI}, and the vault's [[Chestnut.md|Chestnut note]] says what we want.`;

const CHAT = [
  '---',
  'kind: chat',
  'provider: openai-compat',
  'model: glm-5.3-flash',
  `title: Chestnut`,
  `updated: ${ANSWERED}`,
  '---',
  '',
  `## User — ${ASKED}`,
  '',
  'What exists already for Chestnut?',
  '',
  `## Assistant — ${ANSWERED}`,
  '<!-- drey: {"durationMs":27000,"model":"glm-5.3-flash","usage":{"inputTokens":4210,"outputTokens":312}} -->',
  '',
  ANSWER,
  '',
].join('\n');

test.use({
  seedVault: { 'Chestnut.md': '# Chestnut\n\nManage your winter store of nuts like a gardener.\n', [`chats/2026/12/${DAY}-chestnut.md`]: CHAT },
  launchArgs: ['--force-device-scale-factor=2'],
  appConfig: { plugins: { disabled: ['sample', 'templates', 'browser', 'drawio', 'ocr'] }, spellcheck: { enabled: false } },
});

const panelOf = (page: Page) => page.locator('app-panel-frame', { has: page.locator('.assistant-panel') });

/** The Assistant alone in the right dock, wide enough to read: the pointer reaches a message, and the shots show the chat whole. */
async function piaAlone(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1500, height: 900 });
  await viewSwitcher(page).pick('Notes');
  await arrangeDocks(page, { left: ['Files'], shown: ['assistant'], collapsed: [], flexes: {} });
  await page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem('drey.dock') ?? '{}') as { active: string; views: Record<string, Record<string, unknown>> };
    saved.views[saved.active]!['rightW'] = 620;
    localStorage.setItem('drey.dock', JSON.stringify(saved));
  });
  await reloadApp(page);
  await showDockPanel(page, 'assistant', 'Assistant');
  await expect(panelOf(page).getByText('What exists already for Chestnut?')).toBeVisible({ timeout: 30_000 });
}

/** The pointer on a message. */
async function restOn(page: Page, target: ReturnType<Page['locator']>): Promise<void> {
  const box = (await target.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(250);
}

async function leave(page: Page): Promise<void> {
  await page.mouse.move(5, 5);
  await page.waitForTimeout(250);
}

test('req-808: addresses on the web are links in the wikilinks’ colour, and a click goes to the browser’s door', async ({ page, electronApp }) => {
  test.setTimeout(180_000);
  // The base's one door for links is stubbed in the main process before anything is clicked (`window.dreyApi` is
  // frozen in the page, a stub there would not take): no browser opens on the machine that runs this.
  const armed = await electronApp.evaluate(({ shell }) => {
    const opened: string[] = [];
    const stub = (url: string): Promise<void> => {
      opened.push(url);
      return Promise.resolve();
    };
    shell.openExternal = stub;
    (globalThis as unknown as { openedByStub: string[] }).openedByStub = opened;
    return shell.openExternal === stub;
  });
  expect(armed, 'the stub of shell.openExternal took').toBe(true);

  await piaAlone(page);
  const panel = panelOf(page);
  const reply = panel.locator('.tx-answer .tx-reply').first();
  await expect(reply).toBeVisible();

  const web = reply.locator('button.chat-link-web');
  await expect(web).toHaveCount(2);
  await expect(web.nth(0)).toHaveText("i3's assign rule");
  await expect(web.nth(1)).toHaveText(WIKI);
  await expect(web.nth(0)).toHaveAttribute('title', `${I3}, opens in the browser`);
  // A wikilink beside them; the brackets and the address are gone from the text.
  const wikilink = reply.locator('button.chat-link:not(.chat-link-web)');
  await expect(wikilink).toHaveText('Chestnut note');
  expect(await reply.innerText()).not.toContain('](');
  expect(await reply.innerText()).toBe(ANSWER.replace(`[i3's assign rule](${I3})`, "i3's assign rule").replace('[[Chestnut.md|Chestnut note]]', 'Chestnut note'));
  // One colour for every link of the chat.
  const colour = (locator: ReturnType<Page['locator']>): Promise<string> => locator.evaluate((node) => getComputedStyle(node).color);
  expect(await colour(web.nth(0))).toBe(await colour(wikilink));
  expect(await colour(web.nth(1))).toBe(await colour(wikilink));

  // The click reaches the base's door with the address, nothing else: the plugin, the host's SDK implementation,
  // `app:open-external` and `shell.openExternal`.
  await web.nth(0).click();
  await web.nth(1).click();
  await expect.poll(() => electronApp.evaluate(() => (globalThis as unknown as { openedByStub: string[] }).openedByStub)).toEqual([I3, WIKI]);
});

test('req-809: no time column; a message shows its clock first in the line under it, only under the pointer', async ({ page }) => {
  test.setTimeout(180_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await piaAlone(page);
  const panel = panelOf(page);
  const transcript = panel.locator('.assistant-thread:not([hidden])');
  await expect(transcript.locator('.tx-frame')).not.toHaveClass(/tx-timeline/);
  await expect(transcript.locator('[data-tx-time]')).toHaveCount(0);

  const line = panel.locator('.tx-answer > .tx-actions');
  const yours = panel.locator('.tx-you > .tx-actions');
  const opacity = (locator: ReturnType<Page['locator']>): Promise<string> => locator.evaluate((node) => getComputedStyle(node).opacity);
  await expect(line).toHaveText('');
  await expect(yours.locator('.tx-time')).toHaveText(CLOCK);

  // At rest no time is in sight; under the pointer on the answer its line comes; on the owner's message the clock leads.
  await leave(page);
  await expect.poll(() => opacity(line)).toBe('0');
  await expect.poll(() => opacity(yours)).toBe('0');
  // The pointer on the answer's first words — clear of every link, so no tooltip covers the line in the shot.
  const answer = panel.locator('.tx-answer .tx-reply').first();
  const box = (await answer.boundingBox())!;
  const on = { x: box.x + 24, y: box.y + 10 };
  await page.mouse.move(on.x, on.y);
  expect(await page.evaluate(([x, y]) => (document.elementFromPoint(x, y) as HTMLElement | null)?.closest('button')?.className ?? 'text', [on.x, on.y])).toBe('text');
  await expect.poll(() => opacity(line)).toBe('1');
  await expect.poll(() => opacity(yours)).toBe('0');
  // The answer's time, model, duration and tokens stand in the card of its Details button.
  await line.locator('.tx-details').click();
  await expect(page.locator('body > .usage-record .usage-value')).toHaveText([CLOCK, 'glm-5.3-flash', '27 s', '4,210', '312']);
  await page.keyboard.press('Escape');
  await page.locator('.tx-answer .tx-details').blur();
  if (OUT !== '') {
    fs.mkdirSync(OUT, { recursive: true });
    for (const theme of ['dark', 'light'] as const) {
      await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
      await page.waitForTimeout(600);
      await panel.screenshot({ path: path.join(OUT, `chat-links-clock-${theme}.png`) });
    }
  }
  await restOn(page, panel.locator('.tx-you .tx-you-bubble').first());
  await expect.poll(() => opacity(yours)).toBe('1');
  await expect.poll(() => opacity(line)).toBe('0');
  if (OUT !== '') {
    for (const theme of ['dark', 'light'] as const) {
      await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
      await page.waitForTimeout(600);
      await panel.screenshot({ path: path.join(OUT, `chat-clock-own-message-${theme}.png`) });
    }
  }
});
