import * as fs from 'node:fs';
import * as path from 'node:path';
import type { ElectronApplication, Locator, Page } from '@playwright/test';
import { openAssistant } from './fixtures/assistant-head';
import { expect, test, vaultDirOf } from './fixtures/drey';
import { ScriptedModel } from './fixtures/scripted-model';
import { workerPort } from './fixtures/worker-port';

/**
 * Pia's switch (ADR-0219), in the built app: off, the panel, the commands, the errands and the parts of her
 * page are gone and no model is called; on again, she answers in the same chat. No restart either way.
 * With `DREY_BOARD_OUT` it writes the pictures.
 */
const OUT = process.env['DREY_BOARD_OUT'] ?? '';
const PORT = workerPort(27543);
const model = new ScriptedModel([
  { name: 'title', when: { noTools: true, system: /title/i }, reply: { content: 'Pizza dough' } },
  { name: 'dough', when: { user: /dough/ }, reply: { content: 'Flour, water, salt and yeast.' } },
]);

test.use({
  launchArgs: ['--force-device-scale-factor=1'],
  seedVault: { 'pizza.md': '# Pizza dough\n\nMix 500 g flour with the water.\n\n!pia write how long it rests\n' },
  appConfig: { mcp: { enabled: true, http: false }, llm: { enabled: true, provider: 'openai-compat', baseUrl: `http://127.0.0.1:${PORT}/v1`, apiKey: null, model: 'scripted-model' } },
});
test.beforeAll(() => model.start(PORT));
test.afterAll(() => model.stop());

const thread = (page: Page): Locator => page.locator('.assistant-panel .assistant-thread').first();
const errandStart = (page: Page): Locator => page.locator('app-editor .drey-errand-start:not([hidden])');
const icon = (page: Page): Locator => page.locator('[data-widget="assistant"]');
const size = (app: ElectronApplication): Promise<void> => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1400, 900));

async function ask(page: Page, question: string): Promise<void> {
  await openAssistant(page);
  await page.locator('.assistant-panel .assistant-composer .composer-input .cm-content').first().click();
  await page.keyboard.insertText(question);
  await page.keyboard.press('Enter');
}

async function openPia(page: Page): Promise<void> {
  await page.keyboard.press('Control+,');
  await page.locator('app-settings .category', { hasText: 'Pia' }).first().click();
  await expect(page.locator('#pia-on')).toBeVisible();
}

async function shot(page: Page, name: string): Promise<void> {
  if (OUT === '') {
    return;
  }
  fs.mkdirSync(OUT, { recursive: true });
  for (const scheme of ['light', 'dark'] as const) {
    await page.evaluate((mode) => document.documentElement.setAttribute('data-theme', mode), scheme);
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(OUT, `${name}-${scheme}.png`) });
  }
}

async function commandsOf(page: Page, words: string): Promise<string[]> {
  await page.keyboard.press('Control+Shift+P');
  await expect(page.locator('app-palette .palette')).toBeVisible();
  await page.keyboard.type(words);
  await page.waitForTimeout(250);
  const found = await page.locator('app-palette .palette .item', { hasText: words }).allTextContents();
  await page.keyboard.press('Escape');
  await expect(page.locator('app-palette .palette')).toHaveCount(0);
  return found;
}

test('switched off she is gone at once and calls no model; switched on she answers in the same chat', async ({ page, electronApp }, testInfo) => {
  test.setTimeout(180_000);
  await size(electronApp);
  await page.locator('app-dock[side="left"] .node.file', { hasText: 'pizza' }).click();
  await expect(errandStart(page)).toBeVisible({ timeout: 30_000 });
  await ask(page, 'What goes into the dough?');
  await expect(thread(page)).toContainText('Flour, water', { timeout: 30_000 });
  await page.mouse.move(0, 0);
  await shot(page, 'pia-beside-a-note');
  expect(await commandsOf(page, 'new chat on the open note')).toHaveLength(1);

  await openPia(page);
  await expect(page.locator('app-settings .sc-name', { hasText: 'Speaks by herself' })).toBeVisible();
  await shot(page, 'switch-on');
  await page.locator('#pia-on').click();
  await expect(page.locator('app-settings app-settings-pia-off')).toContainText('Off. She calls no model and does nothing in the background.');
  await expect(icon(page)).toHaveCount(0);
  await expect(page.locator('.assistant-panel')).toHaveCount(0);
  await expect(page.locator('app-settings .section-entry')).toHaveCount(0);
  await page.mouse.move(0, 0);
  await shot(page, 'switch-off');
  await page.locator('app-settings .category', { hasText: 'Panels and plugins' }).click();
  await expect(page.locator('[data-plugin-restart-hint]')).toHaveCount(0);
  await expect(page.locator('#plugin-assistant')).not.toBeChecked();
  await page.keyboard.press('Escape');
  expect(await commandsOf(page, 'new chat on the open note')).toEqual([]);
  await expect(errandStart(page)).toHaveCount(0);
  const calls = model.requests.length;

  await openPia(page);
  await page.locator('#pia-on').click();
  await expect(icon(page).first()).toBeVisible({ timeout: 30_000 });
  await page.keyboard.press('Escape');
  await openAssistant(page);
  await expect(thread(page)).toContainText('Flour, water', { timeout: 30_000 });
  expect(model.requests.length).toBe(calls);
  await ask(page, 'And how much dough is that?');
  await expect.poll(() => model.requests.length).toBeGreaterThan(calls);
  const chats = fs.readdirSync(path.join(vaultDirOf(testInfo), 'chats'), { recursive: true }).filter((name) => String(name).endsWith('.md'));
  expect(chats).toHaveLength(1);
});
