import * as fs from 'node:fs';
import * as path from 'node:path';
import type { Page } from '@playwright/test';
import { test, expect, refreshFiles } from './fixtures/drey';
import { openMenu } from './fixtures/menu';

/**
 * req-494 (ADR-0116): plain vaults stay as they are (no conversion); File →
 * *New workspace…* makes the first workspace, the rail shows a tile for
 * each, *New workspace…* creates another
 * with a repository and a read-only reference folder, Files shows each
 * source as a root, and Settings → Workspace edits the definition.
 *
 * With `DREY_FIDELITY_SHOTS=1` it also writes the board's shots to
 * `FID_OUT` (default `test-results/fidelity`) `workspace-*.png`.
 */

const SHOTS = !!process.env['DREY_FIDELITY_SHOTS'];
const OUT = process.env['FID_OUT'] ?? path.resolve(__dirname, '..', 'test-results', 'fidelity');

test.use({
  seedVault: {
    'daily/2026-11-23.md': '# 2026-11-23\n\nRail and workspace review.\n',
    'decisions/rail-and-workspace.md': '# Rail and workspace\n\nOne main folder, repositories, reference folders.\n',
  },
  extraVaults: { Private: { 'ideas.md': '# Ideas\n' } },
  launchArgs: ['--force-device-scale-factor=1'],
});

async function shot(page: Page, name: string, clip?: { x: number; y: number; width: number; height: number }): Promise<void> {
  if (SHOTS) {
    fs.mkdirSync(OUT, { recursive: true });
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(OUT, `workspace-${name}.png`), ...(clip ? { clip } : {}) });
  }
}

async function afterReload(page: Page): Promise<void> {
  await page.waitForLoadState('domcontentloaded');
  await expect(page.locator('app-rail')).toBeVisible({ timeout: 30_000 });
  await refreshFiles(page);
}

test('plain vaults stay as they are; New workspace… makes the first, the switcher, sources, Settings', async ({ page, electronApp, vaultDir }) => {
  test.setTimeout(240_000);
  await electronApp.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0];
    win?.unmaximize();
    win?.setSize(1360, 860);
  });
  await refreshFiles(page);

  // Plain vaults: shown as they are, no switcher, no banner, nothing converted.
  await expect(page.locator('app-rail [data-workspace]')).toHaveCount(0);
  await expect(page.locator('app-dock .vault-row')).toHaveCount(2, { timeout: 15_000 });
  await expect(page.locator('app-dock app-files-panel')).not.toContainText('workspaces');
  expect(fs.existsSync(path.join(vaultDir, '.drey'))).toBe(false);

  // The first workspace: File → New workspace…; its main folder is made under New workspaces in (req-508).
  await openMenu(page, 'File');
  await page.locator('app-menu-button .mb-sub .row', { hasText: 'New workspace…' }).click();
  const first = page.locator('app-new-workspace-dialog .dialog');
  await first.locator('[data-field="name"]').fill('Main');
  await Promise.all([page.waitForEvent('load'), first.locator('[data-action="create"]').click()]);
  await afterReload(page);
  const mainOf = async (id: string): Promise<string> =>
    (await page.evaluate(() => window.dreyApi.getWorkspaces())).workspaces.find((w) => w.id === id)?.mainFolder ?? '';
  expect(fs.existsSync(path.join(await mainOf('main'), '.drey', 'workspace.md'))).toBe(true);
  const open = page.locator('app-rail [data-workspace][aria-current="true"]');
  await expect(open).toHaveAttribute('title', 'Main');
  // The other plain vault is not carried over.
  // req-605: and the main folder hangs under the head, without a root row of its own.
  const mainFiles = page.locator('app-dock app-panel-frame', { has: page.locator('app-files-panel') }).first();
  await expect(mainFiles.locator('.head')).toContainText('Main');
  await expect(mainFiles.locator('.vault-row')).toHaveCount(0);

  // The rail lists it; the next one comes from the File menu.
  await expect(page.locator('app-rail [data-workspace]')).toHaveCount(1);
  await shot(page, 'switcher');
  await openMenu(page, 'File');
  await page.locator('app-menu-button .mb-sub .row', { hasText: 'New workspace…' }).click();

  // New workspace…: a name; no main folder to choose.
  const dialog = page.locator('app-new-workspace-dialog .dialog');
  await expect(dialog).toBeVisible();
  const root = path.dirname(vaultDir);
  await dialog.locator('[data-field="name"]').fill('Lariscus');
  await shot(page, 'new');
  await Promise.all([page.waitForEvent('load'), dialog.locator('[data-action="create"]').click()]);
  await afterReload(page);
  const mainFolder = await mainOf('lariscus');
  await expect(open).toHaveAttribute('title', 'Lariscus');

  // Sources: a repository and a reference folder (the pickers are native, so through the bridge).
  const repo = path.join(root, 'lariscus');
  const archive = path.join(root, 'Specs archive');
  fs.mkdirSync(path.join(repo, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(repo, 'README.md'), '# Lariscus\n');
  fs.mkdirSync(archive, { recursive: true });
  fs.writeFileSync(path.join(archive, 'glossary.md'), '# Glossary\n');
  await page.evaluate(async ([r, a]) => {
    await window.dreyApi.addWorkspaceSource('lariscus', r);
    await window.dreyApi.addWorkspaceSource('lariscus', a, true);
    await window.dreyApi.addWorkspaceSource('lariscus', 'Z:/not/on/this/device', true);
  }, [repo, archive]);
  await refreshFiles(page);

  // Files: the head names the workspace, one root per source, the reference read only, the missing one with Locate….
  const files = page.locator('app-dock app-panel-frame', { has: page.locator('app-files-panel') }).first();
  await expect(files.locator('.head')).toContainText('Lariscus');
  const roots = files.locator('.vault-row');
  await expect(roots).toHaveCount(3);
  await expect(roots.nth(1)).toContainText('Read only');
  await expect(roots.nth(2)).toContainText('Locate…');
  await shot(page, 'files');

  // A reference folder refuses writes, in main as in the tools.
  const refused = await page.evaluate(async () => {
    const vaults = await window.dreyApi.listVaults();
    const ref = vaults.find((v) => v.kind === 'reference' && v.exists);
    try {
      await window.dreyApi.writeVaultFile('x.md', 'no', ref?.id);
      return 'written';
    } catch (error) {
      return String(error);
    }
  });
  expect(refused).toContain('is read only');

  // Settings → Workspace on the cards.
  await page.keyboard.press('Control+,');
  await page.locator('app-settings .category', { hasText: 'Workspace' }).first().click();
  const pane = page.locator('app-settings-vault');
  await expect(pane.locator('[data-workspace]')).toHaveCount(2);
  // req-602: the sources and the purpose live on the workspace's own page, opened from the list.
  await pane.locator('[data-workspace="lariscus"]').click();
  await expect(pane.locator('app-workspace-page')).toBeVisible();
  await expect(pane.locator('[data-source]')).toHaveCount(4);
  await pane.locator('#ws-purpose').fill('A rehearsal app and its crew.');
  await pane.locator('#ws-purpose').blur();
  await expect.poll(() => fs.readFileSync(path.join(mainFolder, '.drey', 'workspace.md'), 'utf8')).toContain('A rehearsal app and its crew.');
  await shot(page, 'settings');
});
