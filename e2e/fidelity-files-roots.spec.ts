import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { test, expect, reloadApp } from './fixtures/drey';

/**
 * req-605: Files, option B. Under a
 * workspace the main folder has no root row -- its tree hangs under the panel head, one step higher
 * -- and the repositories and reference folders follow as roots after a 10 px gap. Three shapes, as
 * the board draws them: Nutty-Express (a repository inside the main folder, shown once),
 * Private (only a main folder), Drey (two repositories and a reference folder); then the head's
 * right-click menu and Collapse all, and last Drey with a notes folder on top. Each launch runs under a temp home of its own
 * (`fixtures/drey.ts`). Writes a shot per shape and theme to `test-results/fidelity/` (or
 * `FID_OUT`) for the side-by-side with the board.
 */
const OUT = process.env['FID_OUT'] ?? path.resolve(__dirname, '..', 'test-results', 'fidelity');

function write(file: string, text = '# Note\n'): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

function gitInit(dir: string): void {
  try {
    execFileSync('git', ['init', '-q', '-b', 'main', dir], { stdio: 'ignore' });
  } catch {
    // Without git the root just shows no branch; the layout is the same.
  }
}

/** The three workspaces of the board, on disk under the test's own folder. */
function seed(root: string): { squirrel: string; nested: string; priv: string; drey: string; repos: string[]; reference: string; notes: string } {
  const squirrel = path.join(root, 'Workspaces', 'Nutty-Express');
  for (const f of ['chats/2026-11-20 Kickoff.md', 'daily/2026-11-26.md', 'templates/Meeting.md', 'Delivery plan.md', 'Ideas.md']) {
    write(path.join(squirrel, f));
  }
  const nested = path.join(squirrel, 'nutty-express');
  for (const f of ['assets/logo.md', 'src/game.md', 'README.md']) {
    write(path.join(nested, f));
  }
  gitInit(nested);

  const priv = path.join(root, 'Workspaces', 'Private');
  for (const f of ['chats/2026-11-21 Recipes.md', 'daily/2026-11-25.md', 'daily/2026-11-26.md', 'templates/Day.md', 'Reading list.md', 'Recipes.md']) {
    write(path.join(priv, f));
  }

  const drey = path.join(root, 'Workspaces', 'Drey');
  for (const f of ['chats/2026-11-24 Review.md', 'daily/2026-11-26.md', 'decisions/rail-and-workspace.md', 'templates/Decision.md', 'Inbox.md']) {
    write(path.join(drey, f));
  }
  const dreyRepo = path.join(root, 'projects', 'drey');
  for (const f of ['docs/overview.md', 'specs/roadmap.md', 'CLAUDE.md']) {
    write(path.join(dreyRepo, f));
  }
  gitInit(dreyRepo);
  const lariscus = path.join(root, 'projects', 'lariscus');
  write(path.join(lariscus, 'README.md'));
  gitInit(lariscus);
  const reference = path.join(root, 'archive', 'Specs archive');
  for (const f of ['2025/q4.md', 'glossary.md']) {
    write(path.join(reference, f));
  }
  const notes = path.join(root, 'My notes');
  for (const f of ['daily/2026-11-26.md', 'Shopping.md']) {
    write(path.join(notes, f));
  }
  return { squirrel, nested, priv, drey, repos: [dreyRepo, lariscus], reference, notes };
}

async function create(page: Page, request: { name: string; mainFolder: string; folders: string[]; readOnlyFolders: string[] }): Promise<string> {
  const made = await page.evaluate((r) => window.dreyApi.createWorkspace({ ...r, existingFolder: true }), request);
  expect(made).toMatchObject({ ok: true });
  return (made as { id: string }).id;
}

async function open(page: Page, id: string): Promise<Locator> {
  await page.evaluate((w) => window.dreyApi.switchWorkspace(w), id);
  await reloadApp(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(page.locator('app-rail [data-workspace][aria-current="true"]')).toBeVisible({ timeout: 30_000 });
  const files = page.locator('app-dock app-panel-frame', { has: page.locator('app-files-panel') }).first();
  await expect(files.locator('.tree-scroll.headless')).toBeVisible({ timeout: 30_000 });
  return files;
}

/** The open workspace's name stands in the panel's head, once, as the button that opens the workspace menu (ADR-0149). */
async function expectNameInHead(files: Locator, name: string): Promise<void> {
  await expect(files.locator('[data-project-switcher]')).toHaveCount(1);
  await expect(files.locator('.head [data-project-switcher] .project-name')).toHaveText(name);
  await expect(files.locator('.head .title')).toHaveCount(0);
}

/** The names of the main folder's top-level rows (above the first root), then the roots. */
async function layout(files: Locator): Promise<{ main: string[]; roots: string[] }> {
  return files.locator('.tree-scroll').evaluate((scroll) => {
    const main: string[] = [];
    const roots: string[] = [];
    let inMain = true;
    for (const row of scroll.querySelectorAll('.node')) {
      const name = row.querySelector('.node-name')?.textContent?.trim() ?? '';
      if (row.classList.contains('vault-row')) {
        inMain = false;
        roots.push(name);
      } else if (inMain && parseFloat((row as HTMLElement).style.paddingLeft) <= 8) {
        // The main tree's top level only: today's daily note may have unfolded `daily`.
        main.push(name);
      }
    }
    return { main, roots };
  });
}

async function shoot(files: Locator, name: string): Promise<void> {
  fs.mkdirSync(OUT, { recursive: true });
  await files.page().waitForTimeout(300);
  await files.screenshot({ path: path.join(OUT, `files-roots-${name}.png`) });
}

for (const theme of ['dark', 'light'] as const) {
  test.describe(`req-605 Files roots, ${theme}`, () => {
    test.use({
      launchArgs: ['--force-device-scale-factor=1'],
      appConfig: { appearance: { theme }, spellcheck: { enabled: false }, plugins: { disabled: ['sample', 'browser', 'drawio', 'ocr'] } },
    });

    test(`the main folder hangs under the head, the other sources follow as roots (${theme})`, async ({ page, vaultDir }) => {
      test.setTimeout(180_000);
      await page.setViewportSize({ width: 1280, height: 900 });
      const s = seed(path.dirname(vaultDir));
      const squirrel = await create(page, { name: 'Nutty-Express', mainFolder: s.squirrel, folders: [s.nested], readOnlyFolders: [] });
      const priv = await create(page, { name: 'Private', mainFolder: s.priv, folders: [], readOnlyFolders: [] });
      const drey = await create(page, { name: 'Drey', mainFolder: s.drey, folders: s.repos, readOnlyFolders: [s.reference] });

      // Nutty-Express: the name once in the head, never as a root; the clone inside the main
      // folder is shown once, as its own root, not also as a folder of the main tree.
      let files = await open(page, squirrel);
      await expectNameInHead(files, 'Nutty-Express');
      await expect.poll(() => layout(files)).toEqual({
        main: ['chats', 'daily', 'templates', 'Delivery plan.md', 'Ideas.md'],
        roots: ['nutty-express'],
      });
      const top = files.locator('.node.folder').first();
      expect(await top.evaluate((el) => getComputedStyle(el).paddingLeft)).toBe('4px');
      const root = files.locator('.node.vault-row').first();
      expect(await root.evaluate((el) => getComputedStyle(el).marginTop)).toBe('10px');
      expect(await root.evaluate((el) => getComputedStyle(el).borderTopWidth)).toBe('1px');
      expect(await root.evaluate((el) => getComputedStyle(el).borderTopColor)).toBe('rgba(0, 0, 0, 0)');
      await shoot(files, `squirrel-${theme}`);

      // Private: only a main folder -- a plain tree under the head, no root at all.
      files = await open(page, priv);
      await expectNameInHead(files, 'Private');
      await expect.poll(() => layout(files)).toEqual({
        main: ['chats', 'daily', 'templates', 'Reading list.md', 'Recipes.md'],
        roots: [],
      });
      await shoot(files, `private-${theme}`);

      // Drey: two repositories and a reference folder as roots, in the file's order.
      files = await open(page, drey);
      await expectNameInHead(files, 'Drey');
      await expect.poll(() => layout(files)).toEqual({
        main: ['chats', 'daily', 'decisions', 'templates', 'Inbox.md'],
        roots: ['drey', 'lariscus', 'Specs archive'],
      });
      await expect(files.locator('.node.vault-row').nth(2)).toContainText('Read only');
      await files.locator('.node.vault-row', { hasText: 'lariscus' }).click();
      await shoot(files, `drey-${theme}`);

      // The head's right-click carries the main folder's menu: the new file and folder of a writable main folder
      // (req-683, the same top-level menu as the tree's empty area), then what its root row carried (req-605),
      // above the panel's own Move and Close.
      await files.locator('.head').first().click({ button: 'right' });
      const menu = files.locator('.ctx-menu').first();
      await expect(menu.locator('button')).toHaveText(['New file', 'New folder', 'Open in File Explorer', 'Refresh', 'Choose a notes folder…', 'Manage workspaces…', 'Move to right dock', 'Move to bottom dock', 'Close']);
      await page.waitForTimeout(200);
      await page.screenshot({ path: path.join(OUT, `files-roots-head-menu-${theme}.png`), clip: await clipOf(files) });
      await page.keyboard.press('Escape');
      await files.locator('.ctx-backdrop').first().click({ force: true });

      // Collapse all folds the folders and every root: only the main tree's top level and the roots stay.
      await files.locator('.head [aria-label="Expand all folders"]').click();
      await expect(files.locator('.head [aria-label="Collapse all folders"]')).toBeVisible();
      await files.locator('.head [aria-label="Collapse all folders"]').click();
      await expect.poll(async () => (await files.locator('.tree-scroll .node').allTextContents()).length).toBe(8);
      await shoot(files, `drey-collapsed-${theme}`);

      // With a notes folder (ADR-0149) it stands on top as *Notes*; the name moves from the head to the project's own
      // row below it, and the project's folders follow in the same order, none of them twice.
      await page.evaluate((folder) => window.dreyApi.setNotesFolder(folder), s.notes);
      files = await open(page, drey);
      await expect(files.locator('.head .title')).toHaveText('Files');
      await expect(files.locator('[data-project-switcher]')).toHaveCount(1);
      await expect(files.locator('.project-head [data-project-switcher] .project-name')).toHaveText('Drey');
      const parts = await files.locator('.files').evaluate((el) => [...el.children].map((part) => part.getAttribute('data-files') ?? part.className));
      expect(parts).toEqual(['notes', 'project', 'tree-scroll headless']);
      await expect(files.locator('[data-files="notes"] .vault-row .node-name')).toHaveText(['Notes']);
      await expect(files.locator('.tree-scroll .vault-row .node-name')).toHaveText(['drey', 'lariscus', 'Specs archive']);
      await shoot(files, `drey-notes-${theme}`);
    });
  });
}

async function clipOf(files: Locator): Promise<{ x: number; y: number; width: number; height: number }> {
  const box = await files.boundingBox();
  if (box === null) {
    throw new Error('Files panel not on screen');
  }
  return { x: box.x, y: box.y, width: box.width + 120, height: Math.min(box.height, 420) };
}
