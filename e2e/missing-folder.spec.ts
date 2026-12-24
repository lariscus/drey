import * as fs from 'node:fs';
import * as path from 'node:path';
import { _electron, type ElectronApplication, type Page } from '@playwright/test';
import { expectActiveNote } from './fixtures/active-note';
import { test, expect, refreshFiles, reloadApp, waitForStartup, waitForStartupReady } from './fixtures/drey';
import { tabSelector } from './fixtures/tabs';

/**
 * The main folder of the open workspace is missing (moved, its drive not connected): what is typed meanwhile is kept
 * like always, and the tabs from before wait for the folder.
 */
test.use({
  seedVault: { 'notes/today.md': '# Today\n' },
  appConfig: { daily: { openOnStartup: false }, spellcheck: { enabled: false }, plugins: { disabled: ['sample', 'browser', 'drawio', 'ocr'] } },
});

async function create(page: Page, name: string, mainFolder: string): Promise<string> {
  fs.mkdirSync(mainFolder, { recursive: true });
  fs.writeFileSync(path.join(mainFolder, 'plan.md'), `# ${name}\n`);
  fs.writeFileSync(path.join(mainFolder, 'soil.md'), '# Soil\n');
  const made = await page.evaluate((r) => window.dreyApi.createWorkspace({ ...r, folders: [], readOnlyFolders: [], existingFolder: true }), { name, mainFolder });
  expect(made).toMatchObject({ ok: true });
  return (made as { id: string }).id;
}

const tab = (page: Page, name: string) => page.locator(tabSelector(), { hasText: name });
const text = (page: Page) => page.locator('app-editor .cm-content').first();

/** The workspace *Garden* with `plan.md` (typed in, not saved) and `soil.md` in tabs. */
async function openGarden(page: Page, folder: string): Promise<void> {
  const id = await create(page, 'Garden', folder);
  await page.evaluate((w) => window.dreyApi.switchWorkspace(w), id);
  await reloadApp(page);
  await page.locator('app-dock[side="left"] .node.file', { hasText: 'plan.md' }).click();
  await expectActiveNote(page, 'plan.md');
  await text(page).click();
  await page.keyboard.type('typed before ');
  await page.locator('app-dock[side="left"] .node.file', { hasText: 'soil.md' }).click();
  await expectActiveNote(page, 'soil.md');
}

/** The unsaved texts Drey keeps on disk. */
function copies(userDataDir: string): string {
  const dir = path.join(userDataDir, 'session-backups');
  return fs.existsSync(dir) ? fs.readdirSync(dir).filter((file) => file.endsWith('.txt')).map((file) => fs.readFileSync(path.join(dir, file), 'utf8')).join('\n') : '';
}

function runs(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** As from the Task Manager: nothing of Drey's own quit runs. */
async function killHard(app: ElectronApplication): Promise<void> {
  const pid = await app.evaluate(() => process.pid);
  process.kill(pid, 'SIGKILL');
  await expect.poll(() => runs(pid), { timeout: 20_000 }).toBe(false);
}

/** Windows lets go of a folder a moment after the program that held it ended. */
async function rename(from: string, to: string): Promise<void> {
  await expect(() => fs.renameSync(from, to)).toPass({ timeout: 20_000 });
}

test('text typed while the folder is missing survives a crash, and the old tabs come back with the folder', async ({ electronApp, page, vaultDir, userDataDir }) => {
  test.setTimeout(240_000);
  const env = await electronApp.evaluate(() => ({ ...process.env }) as Record<string, string>);
  const folder = path.join(path.dirname(vaultDir), 'Garden');
  const away = `${folder}-away`;
  let app = electronApp;
  const start = async (): Promise<Page> => {
    app = await _electron.launch({ args: [path.resolve(__dirname, '..'), `--user-data-dir=${userDataDir}`], env });
    const isMain = (candidate: Page): boolean => candidate.url().startsWith('app://');
    const window = app.windows().find(isMain) ?? (await app.waitForEvent('window', { predicate: isMain, timeout: 60_000 }));
    await waitForStartupReady(window, app);
    return window;
  };

  await openGarden(page, folder);
  await expect.poll(() => copies(userDataDir)).toContain('typed before');
  await killHard(app);
  await rename(folder, away);
  try {
    let window = await start();
    await expect(tab(window, 'plan.md')).toHaveCount(0);
    await window.keyboard.press('Control+n');
    await expect(tab(window, 'untitled.md')).toHaveCount(1);
    await text(window).click();
    await window.keyboard.type('typed meanwhile');
    await expect.poll(() => copies(userDataDir), { timeout: 15_000 }).toContain('typed meanwhile');
    await killHard(app);

    window = await start();
    await expect(tab(window, 'untitled.md')).toHaveCount(1);
    await expect(text(window)).toContainText('typed meanwhile');
    await killHard(app);
    expect(fs.existsSync(folder)).toBe(false);

    await rename(away, folder);
    window = await start();
    for (const name of ['plan.md', 'soil.md', 'untitled.md']) {
      await expect(tab(window, name)).toHaveCount(1);
    }
    await tab(window, 'plan.md').click();
    await expectActiveNote(window, 'plan.md');
    await expect(window.locator('app-editor .cm-content', { hasText: 'typed before' })).toHaveCount(1);
    await tab(window, 'untitled.md').click();
    await expect(window.locator('app-editor .cm-content', { hasText: 'typed meanwhile' })).toHaveCount(1);
  } finally {
    // Its own exit takes its helper processes along, which hold the user data folder.
    const closed = app.waitForEvent('close').catch(() => undefined);
    await app.evaluate(({ app: drey }) => drey.exit(0)).catch(() => undefined);
    await closed;
  }
});

test('while the folder is missing a switch without saving works, and a folder that returns brings its tabs back at once', async ({ page, vaultDir, userDataDir }) => {
  test.setTimeout(180_000);
  const folder = path.join(path.dirname(vaultDir), 'Garden');
  const away = `${folder}-away`;
  const kitchen = await create(page, 'Kitchen', path.join(path.dirname(vaultDir), 'Kitchen'));
  await openGarden(page, folder);
  await expect.poll(() => copies(userDataDir)).toContain('typed before');
  await rename(folder, away);
  await reloadApp(page);
  await expect(tab(page, 'plan.md')).toHaveCount(0);
  await page.keyboard.press('Control+n');
  await text(page).click();
  await page.keyboard.type('typed meanwhile');

  const goTo = async (id: string, answer?: string): Promise<void> => {
    const loaded = page.waitForEvent('load');
    await page.locator(`app-rail [data-workspace="${id}"]`).click();
    if (answer !== undefined) {
      await page.locator('app-confirm-dialog button', { hasText: answer }).click();
    }
    await loaded;
    await waitForStartup(page);
  };
  await goTo(kitchen, "Don't save");
  await expect(tab(page, 'untitled.md')).toHaveCount(0);
  await goTo('garden');
  await expect(text(page)).toContainText('typed meanwhile');

  await rename(away, folder);
  await refreshFiles(page);
  for (const name of ['plan.md', 'soil.md', 'untitled.md']) {
    await expect(tab(page, name)).toHaveCount(1);
  }
  await expect(page.locator(tabSelector('.active'))).toContainText('untitled.md');
  await expect(text(page)).toContainText('typed meanwhile');
});
