import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { FakeDevKit } from '../test-support/fake-dev-kit';
import { writePluginZip } from '../test-support/plugin-zip';
import { test as base, expect, waitForStartup } from './fixtures/drey';

/**
 * *New plugin…* up to the opened project, and a plugin that has Drey install a package. The kit and the registry are a
 * small pair on this computer (`FakeDevKit`); the real kit is proved by `npm run check:dev-kit`.
 */
const test = base.extend<{ kit: FakeDevKit }>({
  kit: async ({}, use, testInfo) => {
    const folder = testInfo.outputPath('kit');
    fs.mkdirSync(folder, { recursive: true });
    const kit = await new FakeDevKit(folder).start();
    await use(kit);
    await kit.stop();
  },
  launchEnv: async ({ kit }, use, testInfo) => {
    const own = (name: string): string => testInfo.outputPath(name);
    await use({
      DREY_DEV_KIT: kit.file,
      LOCALAPPDATA: own('local'),
      XDG_DATA_HOME: own('local'),
      npm_config_cache: own('npm-cache'),
      electron_config_cache: own('electron-cache'),
      PATH: `${path.dirname(process.execPath)}${path.delimiter}${process.env['PATH']}`,
    });
  },
});

test('New plugin… asks for a name, says what it fetches, stops cleanly and opens the project', async ({ page, kit }, testInfo) => {
  test.setTimeout(120_000);
  const workspacesIn = (await page.evaluate(() => window.dreyApi.getWorkspaces())).newWorkspacesIn;
  const taken = path.join(workspacesIn, 'Three old notes');
  fs.mkdirSync(taken, { recursive: true });
  fs.writeFileSync(path.join(taken, 'a.md'), '');

  const dialog = page.locator('app-new-plugin-dialog .dialog');
  const line = dialog.locator('[data-hint="state"]');
  const create = dialog.locator('[data-action="create"]');
  const picture = (name: string): Promise<Buffer> => page.screenshot({ path: testInfo.outputPath(`${name}.png`) });
  await page.keyboard.press('ControlOrMeta+Shift+P');
  await page.keyboard.type('New plugin');
  await page.keyboard.press('Enter');
  await expect(dialog.locator('[data-field="name"]')).toBeFocused();

  await page.keyboard.type('Three old notes');
  await expect(line).toHaveText('Folder is not empty');
  await expect(create).toHaveAttribute('aria-disabled', 'true');
  await picture('taken-name');

  await dialog.locator('[data-field="name"]').fill('Revisit');
  await expect(line).toHaveText(/^Downloads the build tools once, about \d+ MB\.$/);
  await picture('first-time');

  kit.held = true;
  await create.click();
  await expect.poll(() => kit.asked).toContain('/tiny-1.0.0.tgz');
  await expect(line).toHaveText(/^Downloading, \d+ of \d+ MB$/);
  await picture('progress');
  await dialog.locator('[data-action="cancel"]').click();
  await expect(dialog).toBeHidden();
  expect(fs.readdirSync(workspacesIn).filter((name) => /revisit|new-plugin/i.test(name))).toEqual([]);
  kit.release();

  await page.keyboard.press('ControlOrMeta+Shift+P');
  await page.keyboard.type('New plugin');
  await page.keyboard.press('Enter');
  await dialog.locator('[data-field="name"]').fill('Revisit');
  await Promise.all([page.waitForEvent('load', { timeout: 60_000 }), create.click()]);
  await waitForStartup(page);

  const project = path.join(workspacesIn, 'Revisit', 'revisit');
  const state = await page.evaluate(() => window.dreyApi.getWorkspaces());
  expect(state.workspaces.find(({ id }) => id === state.activeId)?.name).toBe('Revisit');
  expect(execFileSync('git', ['log', '--format=%s'], { cwd: project, encoding: 'utf8' }).trim()).toBe('Initial commit');
  expect(JSON.parse(fs.readFileSync(path.join(workspacesIn, 'Revisit', '.drey', 'plugin-project.json'), 'utf8'))).toMatchObject({ id: 'revisit', folder: 'revisit' });
  await expect(page.getByText('revisit', { exact: true }).first()).toBeVisible();
  await picture('opened');
});

test.describe('a plugin that hands Drey a package', () => {
  const HELPER = {
    'plugin.json': JSON.stringify({ id: 'helper', name: 'Helper', version: '1.0.0', requires: { sdk: '1.264' }, main: 'main/index.js' }),
    'main/index.js': `module.exports = { activate(ctx) {
      ctx.ipc.handle('install', (zip, windowId) => ctx.plugins.install(zip, { windowId }));
      ctx.ipc.handle('installed', (id) => ctx.plugins.installed(id));
    } };`,
  };
  test.use({ userDataPlugins: { helper: HELPER } });

  test('has it installed only after the yes in Drey, and Settings says that a restart is waiting', async ({ page, electronApp }, testInfo) => {
    const zip = writePluginZip(testInfo.outputPath('revisit.zip'), { 'plugin.json': JSON.stringify({ id: 'revisit', name: 'Revisit', version: '0.2.0', apiVersion: 1, main: 'main/index.js' }), 'main/index.js': 'module.exports = { activate() {} };' });
    await electronApp.evaluate(({ dialog }) => {
      const seen = ((globalThis as unknown as { seen: unknown[] }).seen = [] as unknown[]);
      dialog.showMessageBox = ((...args: unknown[]) => {
        seen.push(args.at(-1));
        return Promise.resolve({ response: seen.length === 1 ? 1 : 0, checkboxChecked: false });
      }) as typeof dialog.showMessageBox;
    });
    const helper = (method: string, payload: string): Promise<unknown> => page.evaluate(([name, value]) => window.dreyApi.invokePlugin('helper', name!, value), [method, payload]);

    expect(await helper('install', zip)).toEqual({ status: 'refused' });
    expect(await helper('installed', 'revisit')).toBeNull();
    expect(await helper('install', zip)).toEqual({ status: 'installed', id: 'revisit', name: 'Revisit', version: '0.2.0', replaced: null });
    expect(await helper('installed', 'revisit')).toEqual({ name: 'Revisit', version: '0.2.0', running: null, restartWaiting: true });
    const [question] = await electronApp.evaluate(() => (globalThis as unknown as { seen: { message: string; detail: string }[] }).seen);
    expect(question).toMatchObject({ message: 'Install Revisit 0.2.0?' });
    expect(question!.detail).toContain('Its ID is revisit.\nHelper wants to install it.');

    await page.keyboard.press('Control+,');
    await page.locator('.category', { hasText: 'Panels and plugins' }).click();
    await expect(page.locator('[data-plugin-restart-hint]')).toBeVisible();
  });
});
