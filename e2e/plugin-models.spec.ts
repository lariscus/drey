import * as fs from 'node:fs';
import * as path from 'node:path';
import { _electron, type ElectronApplication, type Page } from '@playwright/test';
import { openAssistant } from './fixtures/assistant-head';
import { expect, test as base, vaultDirOf, waitForStartupReady } from './fixtures/drey';
import { ensureOut, OUT } from './fixtures/fidelity-desk';
import { PLUGIN_API_VERSION } from '../shared/plugin-api/versions';

/**
 * A model a plugin brings (ADR-0211), in the built app: picked in the composer beside the provider's, it calls Drey's
 * tools over the server of its answer. A deletion waits for his click; after Stop the question is gone and the note
 * stays. With `DREY_FIDELITY_SHOTS=1` it writes the pictures.
 */
const test = base.extend({
  extraPluginDir: async ({}, use, testInfo) => {
    const dir = testInfo.outputPath('extra-plugins', 'scripted');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'plugin.json'), JSON.stringify({ id: 'scripted', name: 'Scripted models', version: '1.0.0', apiVersion: PLUGIN_API_VERSION.major, main: 'main.cjs' }));
    fs.copyFileSync(path.resolve(__dirname, '../test-support/scripted-models/main.cjs'), path.join(dir, 'main.cjs'));
    await use(path.dirname(dir));
  },
});
test.use({
  launchArgs: ['--force-device-scale-factor=1'],
  seedVault: { 'welcome.md': '# Welcome\n', 'pond.md': '# The pond\n\nSix frogs.\n' },
  appConfig: { llm: { enabled: true, provider: 'openai-compat', baseUrl: 'http://127.0.0.1:9/v1', apiKey: null, model: 'qwen3' }, tools: { vault: { enabled: true, write: 'auto' } } },
});

const thread = (page: Page) => page.locator('.assistant-panel .assistant-thread').first();
const row = (page: Page, name: string) => page.locator('.assistant-model-menu [role="option"]', { hasText: name });

async function ask(page: Page, question: string): Promise<void> {
  await page.locator('.assistant-panel .assistant-composer .composer-input .cm-content').first().click();
  await page.keyboard.insertText(question);
  await page.keyboard.press('Enter');
}

async function shot(page: Page, name: string): Promise<void> {
  if (process.env['DREY_FIDELITY_SHOTS'] !== '1') {
    return;
  }
  ensureOut();
  for (const scheme of ['dark', 'light'] as const) {
    await page.evaluate((mode) => document.documentElement.setAttribute('data-theme', mode), scheme);
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(OUT, `plugin-models-${name}-${scheme}.png`) });
  }
}

const size = (app: ElectronApplication): Promise<void> => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1300, 900));

test('a model of a plugin is picked, reads a note, and deletes one only on his click', async ({ page, electronApp }, testInfo) => {
  test.setTimeout(120_000);
  const note = path.join(vaultDirOf(testInfo), 'pond.md');
  await size(electronApp);
  await openAssistant(page);
  const button = page.locator('.assistant-panel .model-btn').first();
  await button.click();
  await expect(row(page, 'Reader 1 · Script')).toContainText('Test account', { timeout: 30_000 });
  await expect(row(page, 'Talker 1 · Script')).toContainText('No PDF files: it takes pictures only');
  await expect(row(page, 'Reader 2 · Script')).toHaveAttribute('aria-disabled', 'true');
  await shot(page, 'menu');
  await row(page, 'Reader 1 · Script').click();
  await expect(button).toContainText('Reader 1 · Script');

  await ask(page, 'call vault_read {"path":"pond.md"}');
  await expect(thread(page)).toContainText('I heard: 1: # The pond', { timeout: 30_000 });
  await shot(page, 'answer');

  const dialog = page.locator('app-tool-approval-dialog [role="dialog"]');
  await ask(page, 'call vault_delete {"path":"pond.md"}');
  await expect(dialog).toContainText('Delete pond.md?', { timeout: 30_000 });
  // Nothing has happened yet, and the row does not say it has.
  await expect(thread(page)).toContainText('Delete pond.md');
  await expect(thread(page)).not.toContainText('Deleted');
  await shot(page, 'waits');
  await page.evaluate(() => document.querySelector<HTMLElement>('.assistant-panel .assistant-composer button.stop')?.click());
  await expect(dialog).toHaveCount(0);
  expect(fs.existsSync(note)).toBe(true);

  // The stopped question stands in the field again.
  await expect(page.locator('.assistant-panel .assistant-composer .cm-content').first()).toContainText('vault_delete');
  await ask(page, '');
  await dialog.getByRole('button', { name: 'Delete' }).click({ timeout: 30_000 });
  await expect.poll(() => fs.existsSync(note), { timeout: 30_000 }).toBe(false);

  await button.click();
  await row(page, 'Talker 1 · Script').click();
  await button.click();
  // The provider's own model stays a way back, also while its server is not there.
  await expect(row(page, 'qwen3')).toBeVisible();
  await expect(page.locator('.assistant-model-menu')).toContainText('Talker 1 has no levels.');
  await expect(row(page, 'High')).toHaveAttribute('aria-disabled', 'true');
  await shot(page, 'no-effort');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+,');
  await page.locator('app-settings .category', { hasText: 'Assistant' }).click();
  const own = page.locator('[data-setting-key="llm.plugin-private.scripted"]');
  await expect(own.getByRole('switch')).not.toBeChecked();
  await expect(page.locator('[data-setting-key="llm.provider"]')).toContainText('Talker 1 · Script');
  await own.scrollIntoViewIfNeeded();
  await shot(page, 'settings');
});

test('Drey is killed while a deletion waits: after the start no question stands there, and the note is kept', async ({ page, electronApp, userDataDir }, testInfo) => {
  test.setTimeout(120_000);
  const note = path.join(vaultDirOf(testInfo), 'pond.md');
  await openAssistant(page);
  await page.locator('.assistant-panel .model-btn').first().click();
  await row(page, 'Reader 1 · Script').click();
  await ask(page, 'call vault_delete {"path":"pond.md"}');
  await expect(page.locator('app-tool-approval-dialog [role="dialog"]')).toContainText('pond.md', { timeout: 30_000 });
  const { env, pid } = await electronApp.evaluate(() => ({ env: { ...process.env } as Record<string, string>, pid: process.pid }));
  const gone = electronApp.waitForEvent('close');
  process.kill(pid, 'SIGKILL');
  await gone;
  const app = await _electron.launch({ args: [path.resolve(__dirname, '..'), `--user-data-dir=${userDataDir}`], env });
  try {
    const isMain = (candidate: Page): boolean => candidate.url().startsWith('app://');
    const again = app.windows().find(isMain) ?? (await app.waitForEvent('window', { predicate: isMain, timeout: 60_000 }));
    await waitForStartupReady(again, app);
    await again.waitForTimeout(1_000);
    await expect(again.locator('app-tool-approval-dialog [role="dialog"]')).toHaveCount(0);
    await expect(again.locator('.assistant-panel button.stop')).toHaveCount(0);
    expect(fs.existsSync(note)).toBe(true);
  } finally {
    await app.close();
  }
});
