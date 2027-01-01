import { randomBytes } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { _electron, type ElectronApplication, type Locator, type Page } from '@playwright/test';
import { PLUGIN_API_VERSION } from '../shared/plugin-api/versions';
import { PluginListServer } from '../test-support/plugin-list-server';
import { openAssistant } from './fixtures/assistant-head';
import { test as base, expect, waitForStartupReady } from './fixtures/drey';
import { ScriptedModel } from './fixtures/scripted-model';
import { workerPort } from './fixtures/worker-port';

/** *From Lariscus* over the user's Git, against a repository this test serves itself (ADR-0233). */
const manifest = (id: string, name: string, version: string, more: object = {}): Record<string, unknown> => ({ id, name, version, requires: { sdk: `${PLUGIN_API_VERSION.major}.0` }, main: 'main/index.js', ...more });
const MAIN = 'module.exports = { activate() {} };';
const LINES = { crew: 'Agents build and check for you', pictures: 'View pictures and find duplicates', larchitect: 'Map applications, requirements and how they depend' };
const PICTURES_BYTES = 2_100_000;

const test = base.extend<{ list: PluginListServer }>({
  list: async ({}, use, testInfo) => {
    const list = await new PluginListServer(testInfo.outputPath('publisher')).start();
    list.publish(manifest('crew', 'Crew', '0.4.0'), LINES.crew, { 'main/index.js': MAIN, 'data.bin': randomBytes(7_000_000) });
    list.publish(manifest('pictures', 'Pictures', '0.2.0'), LINES.pictures, { 'main/index.js': MAIN, 'data.bin': randomBytes(PICTURES_BYTES) });
    list.publish(manifest('larchitect', 'Larchitect', '0.3.0'), LINES.larchitect, { 'main/index.js': MAIN, 'data.bin': randomBytes(4_000_000) });
    await use(list);
    await list.stop();
  },
  launchEnv: async ({ list }, use) => use({ DREY_E2E_PLUGIN_LIST: list.address }),
  launchArgs: ['--force-device-scale-factor=1.5'],
  appConfig: { appearance: { theme: 'light' }, spellcheck: { enabled: false } },
});

const card = (page: Page): Locator => page.locator('[data-settings-section="offered"]');
const row = (page: Page, name: string): Locator => card(page).locator('app-set-row').filter({ has: page.locator('.sc-name', { hasText: name }) });
const button = (page: Page, name: string): Locator => row(page, name).locator('[data-offer]');
const restartLine = (page: Page): Locator => page.locator('[data-plugin-restart-hint]');

async function openPlugins(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1200, height: 860 });
  await page.keyboard.press('Control+,');
  await expect(page.locator('app-settings')).toBeVisible();
  for (const side of ['Hide left dock', 'Hide right dock']) {
    const hide = page.locator(`app-titlebar button[aria-label="${side}"]`);
    if (await hide.isVisible()) {
      await hide.click();
    }
  }
  await page.locator('app-settings .category', { hasText: 'All plugins' }).first().click();
}

async function startAgain(before: ElectronApplication, userDataDir: string): Promise<{ readonly app: ElectronApplication; readonly page: Page }> {
  const env = await before.evaluate(() => ({ ...process.env }) as Record<string, string>);
  const gone = before.waitForEvent('close');
  await before.evaluate(({ app }) => void setTimeout(() => app.quit(), 0));
  await gone;
  const app = await _electron.launch({ args: [path.resolve(__dirname, '..'), `--user-data-dir=${userDataDir}`, '--force-device-scale-factor=1.5'], env });
  const isMain = (candidate: Page): boolean => candidate.url().startsWith('app://');
  const page = app.windows().find(isMain) ?? (await app.waitForEvent('window', { predicate: isMain, timeout: 60_000 }));
  await waitForStartupReady(page, app);
  return { app, page };
}

test.describe('Settings', () => {
  test.use({ userDataPlugins: { crew: { 'plugin.json': JSON.stringify(manifest('crew', 'Crew', '0.4.0')), 'main/index.js': MAIN } } });

  test('one press installs a plugin of the list, it runs after a restart, and a newer version is an update', async ({ page, electronApp, userDataDir, list }, testInfo) => {
    test.setTimeout(240_000);
    const picture = async (of: Page, name: string): Promise<void> => {
      await of.mouse.move(2, 400);
      await of.screenshot({ path: testInfo.outputPath(`${name}.png`) });
    };
    const statusOf = (of: Page, id: string): Promise<string | undefined> => of.evaluate(async (wanted) => (await window.dreyApi.listPlugins()).find((plugin) => plugin.id === wanted)?.status, id);

    await test.step('the list shows', async () => {
      await openPlugins(page);
      await expect(card(page).locator('.sc-name')).toHaveText(['Crew', 'Pictures', 'Larchitect']);
      await expect(row(page, 'Pictures').locator('.plugin-status')).toHaveText('0.2.0 · 2 MB');
      await expect(page.locator('#plugin-crew')).toHaveCount(1); // in the card and not once more below
      await expect(row(page, 'Crew').locator('#plugin-crew')).toBeChecked();
      await expect(button(page, 'Crew')).toHaveCount(0);
      await expect(restartLine(page)).toHaveCount(0);
      await picture(page, 'page');
    });

    await test.step('the search of Settings finds one that is not installed, and the hit leads to its row', async () => {
      await page.locator('app-settings input.search').fill('pictures');
      await expect(page.locator('app-settings .found')).toHaveText('1 found');
      await expect(page.locator('app-settings .result')).toHaveText(/All plugins ›\s*Pictures\s*Not installed · View pictures and find duplicates/);
      await picture(page, 'search');
      await page.locator('app-settings .result').click();
      await expect(row(page, 'Pictures')).toHaveClass(/setting-found/);
      await expect(button(page, 'Pictures')).toBeInViewport();
    });

    await test.step('Cancel ends the download and leaves nothing', async () => {
      list.bytesPerSecond = 400_000;
      await button(page, 'Pictures').click();
      await expect(row(page, 'Pictures').locator('.sc-desc')).toHaveText(/^Downloading · 1 of 2 MB · [3-9]\d %$/, { timeout: 30_000 });
      await expect(button(page, 'Larchitect')).toBeDisabled();
      await picture(page, 'installing');
      await button(page, 'Pictures').click();
      await expect(button(page, 'Pictures')).toHaveText('Install');
      await expect(row(page, 'Pictures').locator('.sc-desc')).toHaveText(LINES.pictures);
      expect(fs.existsSync(path.join(userDataDir, 'plugins', 'pictures'))).toBe(false);
      // Drey's own look, ten seconds after its start, can fall into this moment and has a folder for as long as it takes.
      await expect.poll(() => fs.readdirSync(path.join(userDataDir, 'plugin-list'))).toEqual(['list.json']);
      list.bytesPerSecond = null;
    });

    await test.step('Install, and the restart line stands above the card', async () => {
      await button(page, 'Pictures').click();
      await expect(row(page, 'Pictures').locator('[data-plugin-pending]')).toHaveText('After restart', { timeout: 30_000 });
      await expect(row(page, 'Pictures').locator('#plugin-pictures')).toBeChecked();
      await expect(restartLine(page)).toHaveCount(1);
      expect((await restartLine(page).boundingBox())!.y).toBeLessThan((await card(page).boundingBox())!.y);
      await picture(page, 'installed');
    });

    list.publish(manifest('pictures', 'Pictures', '0.3.0'), LINES.pictures, { 'main/index.js': MAIN });
    list.publish(manifest('larchitect', 'Larchitect', '0.4.0', { requires: { sdk: `${PLUGIN_API_VERSION.major}.9999` } }), LINES.larchitect, { 'main/index.js': MAIN });
    const again = await startAgain(electronApp, userDataDir);
    try {
      await test.step('after the restart it runs, and the newer version is an update', async () => {
        expect(await statusOf(again.page, 'pictures')).toBe('active');
        await openPlugins(again.page);
        await expect(button(again.page, 'Pictures')).toHaveText('Update');
        await expect(button(again.page, 'Larchitect')).toHaveText('Needs a newer Drey');
        await expect(button(again.page, 'Larchitect')).toBeDisabled();
        await picture(again.page, 'update');
        await button(again.page, 'Pictures').click();
        await expect(row(again.page, 'Pictures').locator('[data-plugin-version]')).toHaveText('0.3.0', { timeout: 30_000 });
        await expect(button(again.page, 'Pictures')).toHaveCount(0);
        await expect(restartLine(again.page)).toHaveCount(1);
      });

      await test.step('without access only the installed ones stay, and nobody is asked to sign in', async () => {
        list.closed = true;
        const before = list.asked;
        await again.page.evaluate(() => window.dreyApi.lookForOfferedPlugins());
        expect(list.asked).toBeGreaterThan(before);
        await expect(card(again.page).locator('.sc-name')).toHaveText(['Crew', 'Pictures']);
        await expect(row(again.page, 'Crew').locator('[data-plugin-remove]')).toBeVisible();
      });
    } finally {
      await again.app.close();
    }
  });
});

test.describe('Pia', () => {
  const PORT = workerPort(29871);
  const model = new ScriptedModel([
    { name: 'title', when: { noTools: true }, reply: { content: 'Duplicate photos' } },
    { name: 'waits', when: { toolResult: /has not run yet/ }, reply: { content: 'I cannot compare pictures myself. The plugin **Pictures** can: it shows the photos of a folder and finds those you have twice.' } },
    { name: 'install', when: { user: /twice/, offers: 'drey_install' }, reply: { toolCalls: [{ name: 'drey_install', args: { plugin: 'Pictures' } }] } },
    { name: 'guide', when: { user: /twice/ }, reply: { toolCalls: [{ name: 'guide_read', args: { id: 'start' } }] } },
    { name: 'thanks', when: { user: /Thank you/ }, reply: { content: 'You are welcome.' } },
  ]);
  const installed = (id: string, name: string, version: string) => ({ 'plugin.json': JSON.stringify(manifest(id, name, version)), 'main/index.js': MAIN });
  test.use({
    seedVault: { 'harbour festival.md': '# Harbour festival\n\nPhotos of Saturday lie in `photos/2026-08`.\n\n- [ ] Choose ten for the poster\n- [ ] Ask Ines for hers\n' },
    launchArgs: ['--force-device-scale-factor=1'],
    userDataPlugins: { crew: installed('crew', 'Crew', '0.4.0'), larchitect: installed('larchitect', 'Larchitect', '0.3.0') },
    appConfig: { appearance: { theme: 'light' }, spellcheck: { enabled: false }, llm: { enabled: true, provider: 'openai-compat', baseUrl: `http://127.0.0.1:${PORT}/v1`, apiKey: null, model: 'scripted-model' } },
  });
  test.beforeAll(() => model.start(PORT));
  test.afterAll(() => model.stop());

  test('knows the plugin that is not installed, and the press on her card installs it', async ({ page, userDataDir }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const ask = async (question: string): Promise<void> => {
      await page.locator('.assistant-panel .assistant-composer .composer-input .cm-content').first().click();
      await page.keyboard.type(question);
      await page.keyboard.press('Enter');
    };
    const LINE = '- Pictures: View pictures and find duplicates';
    await page.evaluate(() => window.dreyApi.lookForOfferedPlugins());
    await page.getByText('harbour festival.md').first().click();
    await openAssistant(page);
    await ask('Which photos of the harbour festival do I have twice?');
    const offer = page.locator('.assistant-panel .ability-card');
    await expect(offer).toHaveText(/^Install Pictures\s*View pictures and find duplicates · 0\.2\.0 · 2 MB\s*Discard\s*Install$/, { timeout: 30_000 });
    expect(JSON.stringify(model.answersOf('guide')[0]!.messages)).toContain(LINE);
    expect(JSON.stringify(model.answersOf('guide')[0]!.messages)).not.toContain('- Crew:');
    await page.screenshot({ path: testInfo.outputPath('pia-card.png') });
    expect(fs.existsSync(path.join(userDataDir, 'plugins', 'pictures'))).toBe(false);

    await offer.getByRole('button', { name: 'Install' }).click();
    await expect(offer).toContainText('Runs after a restart', { timeout: 30_000 });
    await page.screenshot({ path: testInfo.outputPath('pia-installed.png') });
    expect(fs.existsSync(path.join(userDataDir, 'plugins', 'pictures', 'plugin.json'))).toBe(true);

    await ask('Thank you.');
    await expect.poll(() => model.answersOf('thanks').length).toBe(1);
    expect(JSON.stringify(model.answersOf('thanks')[0]!.messages)).not.toContain('plugins are not installed');
  });
});

test.describe('the first start', () => {
  test.use({ seedVault: null });

  test('offers the plugins below the two buttons, and an installed one says that it needs a restart', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 1200, height: 860 });
    await expect(card(page).locator('.sc-name')).toHaveText(['Crew', 'Pictures', 'Larchitect'], { timeout: 30_000 });
    await page.mouse.move(2, 400);
    await page.screenshot({ path: testInfo.outputPath('first-start.png') });
    await button(page, 'Pictures').click();
    await expect(row(page, 'Pictures').locator('.sc-desc')).toHaveText('Runs after a restart', { timeout: 30_000 });
    await expect(row(page, 'Pictures').getByRole('button', { name: 'Restart now' })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('first-start-installed.png') });
  });
});
