/**
 * The stage of the pictures: the built Drey with the example on disk under one short root (`C:/Vaults`), so that no
 * picture shows the path of the machine or the name of its user, and the few moves the two picture files share.
 */
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { test as base, expect, reloadApp } from '../fixtures/drey';
import { day } from './example/dates';
import { GARDEN, NUTTY, PLAN } from './example/firm';
import { NOTES } from './example/notes';

export { expect, reloadApp, PLAN };

export const ROOT = path.resolve(process.env['DREY_SHOTS_ROOT'] ?? (process.platform === 'win32' ? 'C:/Vaults' : '/tmp/vaults'));
const MARKER = path.join(ROOT, '.drey-shots');
export const NOTES_DIR = path.join(ROOT, 'Notes');
export const NUTTY_DIR = path.join(ROOT, 'Nutty Express');
export const GARDEN_DIR = path.join(ROOT, 'Garden');

export const HANDBOOK_DIR = path.resolve(__dirname, '..', '..', 'docs', 'manual', 'img');
export const SITE_DIR = path.resolve(__dirname, '..', '..', process.env['DREY_SITE_SHOTS'] ?? 'test-results/site');

/** The window in CSS pixels. The picture's width is this times the scale factor the app was started with. */
export interface Frame {
  readonly width: number;
  readonly height: number;
}

export const HANDBOOK: Frame = { width: 1440, height: 900 };

/**
 * The start arguments for a device scale factor. It is set at the start and not by the emulation, which leaves the
 * screen's own factor in the picture; so the pictures come out the same on every screen.
 */
export const scaled = (factor: number): { launchArgs: string[] } => ({ launchArgs: ['--lang=en-US', `--force-device-scale-factor=${factor}`] });

/** Removes a root this script made; a folder of that name that is somebody's own is never touched. */
function clearRoot(): void {
  if (!fs.existsSync(ROOT)) return;
  if (!fs.existsSync(MARKER)) {
    throw new Error(`${ROOT} exists and was not made by these pictures: name another folder in DREY_SHOTS_ROOT`);
  }
  fs.rmSync(ROOT, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
}

function write(folder: string, files: Readonly<Record<string, string>>): void {
  for (const [relative, content] of Object.entries(files)) {
    const target = path.join(folder, relative);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  }
}

export const test = base.extend({
  launchArgs: scaled(1.5).launchArgs,
  appConfig: { spellcheck: { enabled: false } },
  vaultDir: async ({}, use) => {
    clearRoot();
    fs.mkdirSync(ROOT, { recursive: true });
    fs.writeFileSync(MARKER, 'Made by `npm run shots`; removed after it.\n');
    write(NOTES_DIR, NOTES);
    write(NUTTY_DIR, NUTTY);
    write(GARDEN_DIR, GARDEN);
    fs.mkdirSync(path.join(ROOT, '.home'), { recursive: true });
    await use(NOTES_DIR);
    clearRoot();
  },
  userDataDir: async ({ vaultDir }, use) => {
    const dir = path.join(path.dirname(vaultDir), '.app');
    fs.mkdirSync(dir, { recursive: true });
    await use(dir);
  },
  launchEnv: { USERPROFILE: path.join(ROOT, '.home'), HOME: path.join(ROOT, '.home') },
});

export function git(folder: string, ...args: string[]): string {
  return execFileSync('git', args, { cwd: folder, encoding: 'utf8' });
}

/** A history of three commits, then one staged file, two changed ones, a new and a deleted one. */
function makeRepository(): void {
  const commit = (subject: string, offset: number): void => {
    git(NUTTY_DIR, 'add', '-A');
    execFileSync('git', ['commit', '-m', subject], { cwd: NUTTY_DIR, env: { ...process.env, GIT_AUTHOR_DATE: `${day(offset)}T10:15:00`, GIT_COMMITTER_DATE: `${day(offset)}T10:15:00` } });
  };
  git(NUTTY_DIR, 'init', '-b', 'main');
  for (const [key, value] of [['user.name', 'Alex Miller'], ['user.email', 'alex@example.com'], ['core.autocrlf', 'false']]) {
    git(NUTTY_DIR, 'config', key, value);
  }
  const plan = path.join(NUTTY_DIR, PLAN);
  const full = fs.readFileSync(plan, 'utf8');
  fs.writeFileSync(plan, full.split('## How an order travels')[0]);
  commit('Plan the spring launch', -12);
  fs.writeFileSync(path.join(NUTTY_DIR, 'Launch', 'Old price list.md'), '# Old prices\n');
  commit('Add the first customers', -6);
  fs.writeFileSync(plan, full.replace('| Flyers and stickers | 180 |', '| Flyers and stickers | 120 |'));
  commit('Route sheet and how an order travels', -2);
  fs.writeFileSync(plan, full);
  const routes = path.join(NUTTY_DIR, 'Launch', 'Route plan.md');
  fs.appendFileSync(routes, '- [ ] Ask the café for a loading spot\n');
  fs.writeFileSync(path.join(NUTTY_DIR, 'Launch', 'Flyer text.md'), '# Flyer text\n\nOne ride, no van, warm bread.\n');
  git(NUTTY_DIR, 'add', 'Launch/Flyer text.md');
  fs.writeFileSync(path.join(NUTTY_DIR, 'Launch', 'Press list.md'), '# Press list\n');
  fs.rmSync(path.join(NUTTY_DIR, 'Launch', 'Old price list.md'));
}

/** The three workspaces, *Notes* as the notes folder on top, *Nutty Express* open and a Git repository. */
export async function makeWorkspaces(page: Page, frame: Frame = HANDBOOK): Promise<void> {
  const made: string[] = [];
  for (const [name, mainFolder, color, icon] of [['Notes', NOTES_DIR, '#5b8fb9', '📓'], ['Nutty Express', NUTTY_DIR, '#c9822b', '🥜'], ['Garden', GARDEN_DIR, '#5f9e62', '🌱']]) {
    const result = await page.evaluate((request) => window.dreyApi.createWorkspace(request), { name, mainFolder, color, icon, existingFolder: true, folders: [], readOnlyFolders: [] });
    expect(result).toMatchObject({ ok: true });
    made.push((result as { id: string }).id);
  }
  await page.evaluate((folder) => window.dreyApi.setNotesFolder(folder), NOTES_DIR);
  await page.evaluate((id) => window.dreyApi.switchWorkspace(id), made[1]);
  makeRepository();
  await restart(page, frame);
}

export async function restart(page: Page, frame: Frame = HANDBOOK): Promise<void> {
  await reloadApp(page);
  await settle(page, frame);
}

export async function settle(page: Page, frame: Frame = HANDBOOK): Promise<void> {
  const session = await page.context().newCDPSession(page);
  await session.send('Emulation.setDeviceMetricsOverride', { width: frame.width, height: frame.height, deviceScaleFactor: 0, mobile: false });
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset['theme'] ?? '')).toBe('dark');
  await page.waitForTimeout(600);
}

/** Opens a file by its name through the quick switcher. */
export async function openNote(page: Page, name: string, expected: string = name): Promise<void> {
  await page.keyboard.press('Control+P');
  const palette = page.locator('app-palette .palette');
  await expect(palette).toBeVisible();
  await page.keyboard.type(name);
  await expect(palette.locator('.item').first()).toContainText(name);
  await page.keyboard.press('Enter');
  await expect(palette).toHaveCount(0);
  await expect(page.locator('app-band-bar .tab[aria-selected="true"]').first()).toContainText(expected);
  await page.waitForTimeout(400);
}

/** The dock's icon of a panel, pressed so that the panel is open (`open`) or not in the dock. */
export async function panel(page: Page, widget: string, open = true): Promise<void> {
  const button = page.locator(`app-dock-strip button[data-widget="${widget}"]`).filter({ visible: true }).first();
  await expect(button).toBeVisible();
  if (((await button.getAttribute('aria-pressed')) === 'true') !== open) {
    await button.click();
  }
  if (open) {
    const folded = page.locator(`app-panel-frame:has(.title-slot) button.chevron[aria-label^="Expand"]`);
    while ((await folded.count()) > 0) await folded.first().click();
  }
  await page.waitForTimeout(300);
}

export interface Clip {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** The smallest rectangle around the elements, with some air, inside the window. */
export async function around(page: Page, air: number, ...targets: Locator[]): Promise<Clip> {
  const boxes = [];
  for (const target of targets) {
    await expect(target).toBeVisible();
    const box = await target.boundingBox();
    if (box !== null) boxes.push(box);
  }
  const size = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  const x = Math.max(0, Math.min(...boxes.map((b) => b.x)) - air);
  const y = Math.max(0, Math.min(...boxes.map((b) => b.y)) - air);
  const right = Math.min(size.width, Math.max(...boxes.map((b) => b.x + b.width)) + air);
  const bottom = Math.min(size.height, Math.max(...boxes.map((b) => b.y + b.height)) + air);
  return { x, y, width: right - x, height: bottom - y };
}

/** Takes the picture `name` into `folder`: the whole window, or a part of it. */
export async function shoot(page: Page, name: string, clip?: Clip, folder: string = HANDBOOK_DIR): Promise<void> {
  fs.mkdirSync(folder, { recursive: true });
  // What a click set going (a panel sliding in, an index reading) has to stand still first.
  await page.waitForTimeout(700);
  await page.screenshot({ path: path.join(folder, `${name}.png`), caret: 'initial', ...(clip ? { clip } : {}) });
}

/** Puts the pointer where nothing reacts to it, so that no tooltip or lit row is in the picture. */
export async function parkMouse(page: Page): Promise<void> {
  const size = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  await page.mouse.move(size.width - 3, size.height - 6);
}

/** The Source control panel alone in the left dock, its history unfolded. */
export async function sourceControl(page: Page): Promise<void> {
  await panel(page, 'git');
  await panel(page, 'calendar', false);
  await panel(page, 'files', false);
  const git = page.locator('app-panel-frame', { has: page.locator('.git-panel') });
  await expect(git.locator('.git-change').first()).toBeVisible();
  if ((await git.locator('.git-log-row').count()) === 0) await git.locator('.git-history .fold').click();
  await expect(git.locator('.git-log-row').first()).toBeVisible();
}
