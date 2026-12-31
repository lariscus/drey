import * as path from 'node:path';
import type { ElectronApplication } from '@playwright/test';
import { test, expect, type Page } from './fixtures/drey';
import { expectActiveNote } from './fixtures/active-note';

/**
 * The map of a `map` block (ADR-0229). No tile server is asked: every tile is drawn here.
 */
const BLOCK = [
  '```map',
  'Senso-ji | 35.7148, 139.7967 | Day 1',
  'Ueno Park | 35.7156, 139.7745 | Day 1',
  'Akihabara | 35.6984, 139.7731 | Day 1',
  'Tokyo Skytree | 35.7101, 139.8107 | Day 1',
  'Meiji Jingu | 35.6764, 139.6993 | Day 2',
  'Shibuya Crossing | 35.6595, 139.7005 | Day 2',
  'Shinjuku Gyoen | 35.6852, 139.7100 | Day 2',
  'Tsukiji, near the river',
  '```',
];
const NOTE = ['# Two days in Tokyo', '', 'The east first, the parks on the second day.', '', ...BLOCK, '', 'The hotel is still open.', ''].join('\n');
const CHAT = ['---', 'kind: chat', 'note: v-main::tokyo.md', 'title: Days in Tokyo', 'updated: 2026-11-21T10:05:00', '---', '', '## User \u2014 2026-11-21T10:04:00', '', 'Show me both days.', '', '## Assistant \u2014 2026-11-21T10:05:00', '', 'The temples lie close together:', '', ...BLOCK, ''].join('\n');

const OUT = process.env['DREY_MAP_SHOTS'];

/** A tile that joins its neighbours: streets at fixed places, a park and a river. */
function tile(address: string): string {
  const [x, y] = address.match(/\/(\d+)\/(\d+)\.png/)!.slice(1).map(Number) as [number, number];
  const river = x % 4 === 1 ? '<path d="M150 0C110 90 200 160 150 256" stroke="#aad3df" stroke-width="46" fill="none"/>' : '';
  const park = (x + y) % 3 === 0 ? '<rect x="30" y="80" width="90" height="70" rx="8" fill="#c8e6b9"/>' : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#f2efe9"/>${park}${river}<g stroke="#fff" fill="none"><path d="M0 64H256M200 0V256" stroke-width="7"/><path d="M0 190H256M70 0V256M0 128H256M130 0V256" stroke-width="3"/></g><path d="M0 230H256" stroke="#f7c98b" stroke-width="9"/></svg>`;
}

/** What was asked for, and answers it. */
async function standIn(page: Page): Promise<string[]> {
  const asked: string[] = [];
  await page.context().route(/openstreetmap\.org/, (route) => {
    asked.push(route.request().url());
    return route.fulfill({ contentType: 'image/svg+xml', body: tile(route.request().url()) });
  });
  return asked;
}

async function shot(page: Page, name: string): Promise<void> {
  if (OUT === undefined) {
    return;
  }
  for (const scheme of ['light', 'dark']) {
    await page.evaluate((mode) => document.documentElement.setAttribute('data-theme', mode), scheme);
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(OUT, `${name}-${scheme}.png`) });
  }
}

const size = (app: ElectronApplication, width: number): Promise<void> => app.evaluate(({ BrowserWindow }, wide) => BrowserWindow.getAllWindows()[0]!.setContentSize(wide, 1000), width);

async function openNote(page: Page): Promise<void> {
  await page.locator('app-dock[side="left"] .node.file', { hasText: 'tokyo.md' }).click();
  await expectActiveNote(page, 'tokyo.md');
}

test.describe('a map in a note', () => {
  test.use({ launchArgs: ['--force-device-scale-factor=1'], seedVault: { 'tokyo.md': NOTE }, appConfig: { appearance: { theme: 'light' } } });

  test('loads only once it is asked for, moves, and prints as it stands', async ({ page, electronApp }, testInfo) => {
    const asked = await standIn(page);
    await size(electronApp, 1300);
    await openNote(page);
    const block = page.locator('app-editor .map-block');
    await expect(block.locator('.map-place')).toHaveCount(7);
    await expect(block.locator('.map-wrong')).toContainText('Line 8 is no place: Tsukiji, near the river');
    await shot(page, 'before');
    expect(asked).toEqual([]);

    await block.getByRole('button', { name: 'Show map', exact: true }).click();
    await expect(block.locator('.map-mark')).toHaveCount(7);
    await expect.poll(() => asked.length).toBeGreaterThan(0);
    await expect(block.locator('.map-credit')).toBeVisible();
    await shot(page, 'map');

    const canvas = block.locator('.map-canvas');
    const mark = block.locator('.map-mark').first();
    const [box, before] = [(await canvas.boundingBox())!, (await mark.boundingBox())!];
    await page.mouse.move(box.x + 60, box.y + 60);
    await page.mouse.down();
    await page.mouse.move(box.x + 130, box.y + 90, { steps: 4 });
    await page.mouse.up();
    expect(Math.round((await mark.boundingBox())!.x - before.x)).toBe(70);
    await canvas.press('0');
    await expect.poll(async () => Math.round((await mark.boundingBox())!.x)).toBe(Math.round(before.x));

    // Paper shows it as it stands.
    const pdf = testInfo.outputPath('tokyo.pdf');
    await electronApp.evaluate(({ dialog }, filePath) => Object.assign(dialog, { showSaveDialog: async () => ({ canceled: false, filePath }) }), OUT === undefined ? pdf : path.join(OUT, 'tokyo.pdf'));
    const loaded = asked.length;
    await page.locator('app-dock[side="left"] .node.file', { hasText: 'tokyo.md' }).click({ button: 'right' });
    await page.locator('.ctx-menu button', { hasText: 'Export as PDF' }).click();
    await expect.poll(() => asked.length, { timeout: 30_000 }).toBeGreaterThan(loaded);
  });
});

test.describe('a map in an answer', () => {
  test.use({ launchArgs: ['--force-device-scale-factor=1'], seedVault: { 'tokyo.md': '# Tokyo\n', 'chats/2026/11/tokyo-days.md': CHAT }, appConfig: { appearance: { theme: 'light' }, editor: { alwaysShowMaps: true } } });

  test('waits for the press even where maps are always shown', async ({ page, electronApp }) => {
    const asked = await standIn(page);
    await size(electronApp, 1300);
    await openNote(page);
    const button = page.locator('app-dock[side="right"] app-dock-strip button[data-widget="assistant"]');
    if ((await button.getAttribute('aria-pressed')) !== 'true') {
      await button.click();
    }
    await page.locator('.chat-switch').click();
    await page.locator('.assistant-panel .assistant-chatlist-row', { hasText: 'Days in Tokyo' }).click();
    const block = page.locator('.assistant-thread .map-block');
    await expect(block.locator('.map-place')).toHaveCount(7);
    await expect(block.getByRole('button', { name: 'Always show maps' })).toHaveAttribute('aria-disabled', 'true');
    await page.setViewportSize({ width: 1300, height: 1700 });
    await block.locator('.map-ask').scrollIntoViewIfNeeded();
    await shot(page, 'answer-before');
    expect(asked).toEqual([]);
    await block.getByRole('button', { name: 'Show map', exact: true }).click();
    await expect.poll(() => asked.length).toBeGreaterThan(0);
    await block.locator('.map-canvas').scrollIntoViewIfNeeded();
    await shot(page, 'answer-map');
  });
});
