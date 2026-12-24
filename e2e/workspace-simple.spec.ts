import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { Page } from '@playwright/test';
import { test, expect, refreshFiles } from './fixtures/drey';
import { openMenu } from './fixtures/menu';

/**
 * req-508b (ADR-0116, board `workspace-simple.html`): a workspace is made in one
 * dialog — a name, About and one Git URL (here a local bare repository as the "remote"). The
 * URL is checked, the workspace is made under *New workspaces in* and switched to, and the
 * clone runs on the repository's root row in Files. A second workspace, then a switch back.
 *
 * With `DREY_FIDELITY_SHOTS=1` it writes `workspace-simple-*.png` to `FID_OUT`.
 */

const SHOTS = !!process.env['DREY_FIDELITY_SHOTS'];
const OUT = process.env['FID_OUT'] ?? path.resolve(__dirname, '..', 'test-results', 'fidelity');

test.use({
  seedVault: { 'notes/today.md': '# Today\n' },
  launchArgs: ['--force-device-scale-factor=1'],
  appConfig: { plugins: { disabled: ['sample', 'browser', 'drawio', 'ocr'] }, spellcheck: { enabled: false } },
});

const git = (cwd: string, ...args: string[]): void => {
  execFileSync('git', ['-c', 'core.autocrlf=false', ...args], { cwd, stdio: 'ignore' });
};

/** A bare repository with one commit, the dialog's "remote". */
function bareRepo(root: string, name: string): string {
  const work = path.join(root, 'seed', name);
  fs.mkdirSync(work, { recursive: true });
  fs.writeFileSync(path.join(work, 'README.md'), `# ${name}\n`);
  git(work, 'init', '-q', '-b', 'main');
  git(work, 'add', '.');
  git(work, '-c', 'user.name=e2e', '-c', 'user.email=e2e@example.invalid', 'commit', '-q', '-m', 'seed');
  const bare = path.join(root, 'remotes', `${name}.git`);
  git(root, 'clone', '-q', '--bare', work, bare);
  return bare;
}

async function shot(page: Page, name: string, clip?: { x: number; y: number; width: number; height: number }): Promise<void> {
  if (SHOTS) {
    fs.mkdirSync(OUT, { recursive: true });
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(OUT, `workspace-simple-${name}.png`), ...(clip ? { clip } : {}) });
  }
}

async function afterReload(page: Page): Promise<void> {
  await page.waitForLoadState('domcontentloaded');
  await expect(page.locator('app-rail')).toBeVisible({ timeout: 30_000 });
  await refreshFiles(page);
}

async function openDialog(page: Page): Promise<ReturnType<Page['locator']>> {
  if ((await page.locator('app-rail [data-workspace]').count()) > 0) {
    await openMenu(page, 'File');
    await page.locator('app-menu-button .mb-sub .row', { hasText: 'New workspace…' }).click();
  } else {
    await page.keyboard.press('Control+,');
    await page.locator('app-settings .category', { hasText: 'Workspace' }).first().click();
    await page.locator('app-settings-vault button', { hasText: 'New workspace…' }).first().click();
  }
  const dialog = page.locator('app-new-workspace-dialog .dialog');
  await expect(dialog).toBeVisible();
  return dialog;
}

test('one dialog with a Git URL makes the workspace, clones it in Files, and switches', async ({ page, electronApp, vaultDir }) => {
  test.setTimeout(240_000);
  await electronApp.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0];
    win?.unmaximize();
    win?.setSize(1360, 860);
  });
  const root = path.dirname(vaultDir);
  const remote = bareRepo(root, 'lariscus');
  await refreshFiles(page);

  // The dialog (req-535): icon, name, Location, About, Git repository; 420 px, nothing scrolls.
  let dialog = await openDialog(page);
  await expect(dialog.locator('[data-field="main"]')).toHaveCount(0);
  await expect(dialog.locator('[data-field="location"]')).toBeVisible();
  await expect(dialog.locator('[data-action="create"]')).toHaveAttribute('aria-disabled', 'true');
  const box = await dialog.evaluate((node) => {
    const body = node.querySelector('.body') as HTMLElement;
    const about = node.querySelector('[data-field="about"]') as HTMLElement;
    // offsetWidth/Height: the layout size, not the open animation's scale.
    return { width: (node as HTMLElement).offsetWidth, scrolls: body.scrollHeight > body.clientHeight, about: about.offsetHeight };
  });
  expect(box.width).toBe(420);
  expect(box.scrolls).toBe(false);
  expect(box.about).toBeGreaterThanOrEqual(72);
  // The dialog's second part (req-644b, req-703): *Add repository* opens the menu (clone from a URL, add a folder).
  await dialog.locator('[data-action="add-repository"]').click();
  // The menu floats over the footer, never clipped: its last row is the topmost element there.
  const onTop = await dialog.locator('.add-menu').evaluate((menu) => {
    const last = menu.lastElementChild as HTMLElement;
    const r = last.getBoundingClientRect();
    return menu.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
  });
  expect(onTop).toBe(true);
  await page.keyboard.press('Escape');
  await expect(dialog.locator('.add-menu')).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await shot(page, 'dialog-empty');

  // A wrong URL: checked first, git's own line stays in the dialog.
  await dialog.locator('[data-field="url"]').fill(path.join(root, 'remotes', 'larsicus.git'));
  // The name follows the repository's own name, as it is (req-644b): not capitalised.
  await expect(dialog.locator('[data-field="name"]')).toHaveValue('larsicus');
  await dialog.locator('[data-action="create"]').click();
  await expect(dialog.locator('[data-error="remote"]')).toBeVisible({ timeout: 30_000 });
  await shot(page, 'dialog-error');

  // The right one: the name follows the URL; About; Create switches to the new workspace.
  await dialog.locator('[data-field="url"]').fill(remote);
  await expect(dialog.locator('[data-field="name"]')).toHaveValue('lariscus');
  await dialog.locator('[data-field="name"]').fill('Lariscus');
  await dialog.locator('[data-field="about"]').fill('Planning and tickets for the Lariscus web app.');
  await shot(page, 'dialog-filled');
  await Promise.all([page.waitForEvent('load'), dialog.locator('[data-action="create"]').click()]);
  await afterReload(page);
  const open = page.locator('app-rail [data-workspace][aria-current="true"]');
  await expect(open).toHaveAttribute('title', 'Lariscus');

  // The main folder is under New workspaces in; the clone lands in it and shows as its own root.
  const state = await page.evaluate(() => window.dreyApi.getWorkspaces());
  const lariscus = state.workspaces.find((w) => w.id === 'lariscus');
  expect(lariscus?.mainFolder).toBe(path.join(state.newWorkspacesIn, 'Lariscus'));
  expect(lariscus?.purpose).toBe('Planning and tickets for the Lariscus web app.');
  await expect.poll(() => fs.existsSync(path.join(lariscus?.mainFolder ?? '', 'lariscus', 'README.md')), { timeout: 60_000 }).toBe(true);
  await refreshFiles(page);
  const files = page.locator('app-dock app-panel-frame', { has: page.locator('app-files-panel') }).first();
  // req-605: the main folder has no root row; the clone is the one root.
  const roots = files.locator('.vault-row');
  await expect(roots).toHaveCount(1);
  await expect(roots.nth(0)).toContainText('lariscus');
  await expect(files.locator('[data-clone]')).toHaveCount(0);
  const definition = fs.readFileSync(path.join(lariscus?.mainFolder ?? '', '.drey', 'workspace.md'), 'utf8');
  expect(definition).toContain('url:');
  expect(definition).not.toContain('path:');

  // A second workspace, then the switcher lists both and switches back.
  dialog = await openDialog(page);
  await dialog.locator('[data-field="name"]').fill('Private');
  await Promise.all([page.waitForEvent('load'), dialog.locator('[data-action="create"]').click()]);
  await afterReload(page);
  await expect(open).toHaveAttribute('title', 'Private');
  await expect(page.locator('app-rail [data-workspace]')).toHaveCount(2);
  await shot(page, 'switcher');
  await Promise.all([page.waitForEvent('load'), page.locator('app-rail [data-workspace="lariscus"]').click()]);
  await afterReload(page);
  await expect(open).toHaveAttribute('title', 'Lariscus');
  await expect(roots).toHaveCount(1);

  // req-535: a chosen location that is not empty greys Create; taken as an existing folder it
  // becomes the main folder as it is.
  const tools = path.join(root, 'projects', 'Tools');
  fs.mkdirSync(tools, { recursive: true });
  fs.writeFileSync(path.join(tools, 'README.md'), '# Tools\n');
  git(tools, 'init', '-q', '-b', 'main');
  const parent = path.join(root, 'projects');
  await electronApp.evaluate(({ dialog: native }, folder) => {
    native.showOpenDialog = (() => Promise.resolve({ canceled: false, filePaths: [folder] })) as typeof native.showOpenDialog;
  }, parent);
  dialog = await openDialog(page);
  await dialog.locator('[data-field="name"]').fill('Tools');
  await dialog.locator('[data-action="change-location"]').click();
  await dialog.locator('[data-action="choose-location"]').click();
  await expect(dialog.locator('[data-field="location"]')).toHaveText(tools);
  await expect(dialog.locator('[data-hint="location"]')).toContainText('Folder is not empty', { timeout: 10_000 });
  await expect(dialog.locator('[data-action="create"]')).toHaveAttribute('aria-disabled', 'true');
  await shot(page, 'dialog-not-empty');
  await dialog.locator('[data-action="use-as-existing"]').click();
  // The clone row is open from the start since req-703 and belongs to the repositories, not to the main folder:
  // using the folder as it is leaves it empty, so nothing is cloned.
  await expect(dialog.locator('[data-field="url"]')).toHaveValue('');
  await expect(dialog.locator('[data-hint="location"]')).toHaveText('Existing folder · your files stay as they are');
  await Promise.all([page.waitForEvent('load'), dialog.locator('[data-action="create"]').click()]);
  await afterReload(page);
  await expect(open).toHaveAttribute('title', 'Tools');
  expect(fs.existsSync(path.join(tools, '.drey', 'workspace.md'))).toBe(true);
});
