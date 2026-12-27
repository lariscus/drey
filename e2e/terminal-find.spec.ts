import * as fs from 'node:fs';
import * as path from 'node:path';
import type { ElectronApplication, Locator, Page } from '@playwright/test';
import { test, expect } from './fixtures/drey';
import { tabSelector } from './fixtures/tabs';
import { ENABLED, SEED, panel, run, showTerminal } from './fixtures/terminal-panel';

/**
 * The terminal's find bar, a link and a clipboard write of a program, the question before a paste that runs, and
 * *Open in terminal* of the Files panel. A real shell without bracketed paste (cmd, elsewhere sh) that prints prepared
 * files. The page's clipboard and the system's browser are replaced, so neither is touched.
 */

const WINDOWS = process.platform === 'win32';
const PRINT = WINDOWS ? 'type' : 'cat';
const ESC = '\u001b';
const marked = (target: string, text: string): string => `${ESC}]8;;${target}${ESC}\\${text}${ESC}]8;;${ESC}\\`;
const LOG = Array.from({ length: 60 }, (_, i) => `10:${String(i).padStart(2, '0')} order ${i + 1}: ${i % 5 === 0 ? 'Bakery North, delivered' : 'packed'}`).join('\r\n');
const FILES = {
  'orders.log': `${LOG}\r\n${'a'.repeat(60)}\r\n`,
  'links.txt': `see ${marked('https://drey.example@orders.example/list', 'the order list')} or ${marked('file:///C:/Windows/System32/calc.exe', 'the calculator')}\r\n`,
  'copies.txt': `${ESC}]52;c;${Buffer.from('order 7').toString('base64')}\u0007copied one\r\n`,
  'copies-more.txt': `${ESC}]52;c;${Buffer.from('order 8').toString('base64')}\u0007copied two\r\n`,
  'repo/readme.md': '# Repo\n',
};
const SHELL = WINDOWS ? { defaultProfile: 'cmd' } : { defaultProfile: 'own:sh', ownProfiles: [{ id: 'sh', name: 'sh', program: '/bin/sh', args: '', startIn: 'vault', folder: '', env: '' }] };

test.use({
  // The pictures are 1600 px wide, whatever the screen's scale.
  launchArgs: ['--force-device-scale-factor=1'],
  seedVault: { ...SEED, ...FILES },
  userDataPlugins: { terminal: { 'config.json': JSON.stringify(SHELL) } },
  appConfig: { ...ENABLED, appearance: { theme: 'light' }, spellcheck: { enabled: false } },
});

/** A terminal that answered once; the page's clipboard keeps what is written in `window.board`. */
async function ready(page: Page, vaultDir: string): Promise<Locator> {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.locator('app-editor, .empty').first().waitFor();
  await page.evaluate(() => {
    const board = { text: '' };
    Object.assign(window, { board });
    Object.defineProperty(navigator, 'clipboard', { value: { readText: async () => board.text, writeText: async (text: string) => void (board.text = text) } });
  });
  await showTerminal(page);
  const screen = panel(page).locator('.term-pane .term-screen').first();
  await expect(screen.locator('.xterm')).toBeVisible({ timeout: 30_000 });
  await answers(page, screen, path.join(vaultDir, 'ready.txt'));
  return screen;
}

/** The shell runs what is typed: keys pressed before it started are lost. */
async function answers(page: Page, screen: Locator, file: string): Promise<void> {
  await expect(async () => {
    await run(page, screen, `echo ok> ${path.basename(file)}`);
    await expect.poll(() => fs.existsSync(file), { timeout: 4_000 }).toBe(true);
  }).toPass({ timeout: 40_000 });
}

const board = (page: Page): Promise<string> => page.evaluate(() => (window as unknown as { board: { text: string } }).board.text);
const setBoard = (page: Page, text: string): Promise<void> => page.evaluate((value) => void ((window as unknown as { board: { text: string } }).board.text = value), text);

test('the find bar counts and marks the hits, and moves nothing', async ({ page, vaultDir, cspViolations }) => {
  test.setTimeout(120_000);
  const screen = await ready(page, vaultDir);
  await run(page, screen, `${PRINT} orders.log && echo done> done.txt`);
  await expect.poll(() => fs.existsSync(path.join(vaultDir, 'done.txt')), { timeout: 30_000 }).toBe(true);
  const before = await screen.boundingBox();

  await page.keyboard.press('Control+F');
  const bar = panel(page).locator('.term-find');
  const count = bar.locator('.term-find-count');
  await expect(bar.getByRole('textbox')).toBeFocused();
  await expect(bar.locator('.icon-btn', { has: page.locator('svg') }).first()).toBeDisabled();
  await page.keyboard.type('bakery');
  await expect(count).toHaveText('12 of 12');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.press('Shift+Enter');
  await expect(count).toHaveText('10 of 12');
  await page.keyboard.press('Enter');
  await expect(count).toHaveText('11 of 12');
  await page.screenshot({ path: test.info().outputPath('find-bar.png'), animations: 'disabled' });
  expect(await screen.boundingBox()).toEqual(before);

  await bar.getByRole('button', { name: 'Match case' }).click();
  await expect(count).toHaveText('No results');
  await bar.getByRole('button', { name: 'Match case' }).click();
  await expect(count).toHaveText('12 of 12');
  await bar.getByRole('button', { name: 'Regular expression' }).click();
  await bar.getByRole('textbox').fill('order (1|2):');
  await expect(count).toHaveText('2 of 2');
  await bar.getByRole('textbox').fill('order (');
  await expect(count).toHaveText('Invalid pattern');
  await bar.getByRole('textbox').fill('(a+)+b');
  // The pattern would run for years; the window goes on meanwhile.
  expect(await page.evaluate(() => new Promise((done) => setTimeout(() => done('usable'), 100)))).toBe('usable');
  await expect(count).toHaveText('Takes too long');
  await bar.getByRole('textbox').fill('order 6\\d');
  await expect(count).toHaveText('1 of 1');

  await page.keyboard.press('Escape');
  await expect(bar).toBeHidden();
  await expect(screen.locator('textarea')).toBeFocused();
  expect(cspViolations).toEqual([]);
});

test('lines that would run are shown before they are pasted, and only the button runs them', async ({ page, vaultDir }) => {
  test.setTimeout(120_000);
  const screen = await ready(page, vaultDir);
  const made = path.join(vaultDir, 'made.txt');
  await setBoard(page, 'echo Bakery North> made.txt\necho Bakery South>> made.txt\necho all orders written\n');
  const question = page.locator('.term-paste');

  // An Enter right after the paste answers no, whichever way it was pasted.
  await page.keyboard.press('Control+V');
  await expect(question.locator('li')).toHaveCount(3);
  await page.screenshot({ path: test.info().outputPath('paste-question.png'), animations: 'disabled' });
  await page.keyboard.press('Enter');
  await expect(question).toHaveCount(0);
  await expect(screen.locator('textarea')).toBeFocused();
  await screen.locator('textarea').evaluate((field, text) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', text);
    field.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
  }, await board(page));
  await expect(question).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(question).toHaveCount(0);
  await page.waitForTimeout(1_500);
  expect(fs.existsSync(made)).toBe(false);

  await page.keyboard.press('Control+V');
  await question.getByRole('button', { name: 'Paste' }).click();
  await expect.poll(() => fs.existsSync(made) && fs.readFileSync(made, 'utf8'), { timeout: 15_000 }).toContain('Bakery South');
});

async function openedLinks(electronApp: ElectronApplication): Promise<() => Promise<string[]>> {
  await electronApp.evaluate(({ shell }) => {
    const opened: string[] = [];
    Object.assign(globalThis, { openedByStub: opened });
    shell.openExternal = async (url) => void opened.push(url);
  });
  return () => electronApp.evaluate(() => (globalThis as unknown as { openedByStub: string[] }).openedByStub);
}

test('a program\'s link shows where it leads, its clipboard write is asked about once, and Files opens a terminal in a folder', async ({ page, electronApp, vaultDir }) => {
  test.setTimeout(150_000);
  const opened = await openedLinks(electronApp);
  const screen = await ready(page, vaultDir);
  const frame = panel(page);

  await run(page, screen, WINDOWS ? 'cls && type links.txt' : 'clear && cat links.txt');
  await page.waitForTimeout(1_500);
  const cell = await screen.evaluate((host) => {
    const box = host.querySelector('.xterm-screen')!.getBoundingClientRect();
    return { x: box.x, y: box.y, width: box.width, height: box.height };
  });
  const hint = page.locator('.terminal-link');
  // The text stands in one of the first rows, whatever the shell printed before it.
  let at = { x: 0, y: 0 };
  await expect(async () => {
    for (let y = cell.y + 6; y < cell.y + Math.min(cell.height, 120); y += 8) {
      at = { x: cell.x + 60, y };
      await page.mouse.move(at.x, at.y, { steps: 2 });
      await page.waitForTimeout(60);
      if (await hint.isVisible()) return;
    }
    throw new Error('no link under the pointer');
  }).toPass({ timeout: 15_000 });
  await expect(hint.locator('.terminal-link-host')).toContainText('orders.example');
  await expect(hint.locator('.terminal-link-address')).toHaveText('https://drey.example@orders.example/list');
  await page.screenshot({ path: test.info().outputPath('link.png'), animations: 'disabled' });
  await page.mouse.click(at.x, at.y);
  expect(await opened()).toEqual([]);
  await page.keyboard.down('Control');
  await page.mouse.click(at.x, at.y);
  for (let x = cell.x + 150; x < cell.x + 330; x += 20) {
    await page.mouse.click(x, at.y);
  }
  await page.keyboard.up('Control');
  expect(new Set(await opened())).toEqual(new Set(['https://drey.example@orders.example/list']));

  const card = frame.locator('.term-ask');
  await run(page, screen, `${PRINT} copies.txt`);
  await expect(card.locator('pre')).toHaveText('order 7');
  await page.screenshot({ path: test.info().outputPath('clipboard-question.png'), animations: 'disabled' });
  expect(await board(page)).toBe('');
  await card.getByRole('button', { name: 'Allow in this terminal' }).click();
  await expect(screen.locator('textarea')).toBeFocused();
  await expect.poll(() => board(page)).toBe('order 7');
  await run(page, screen, `${PRINT} copies-more.txt`);
  await expect.poll(() => board(page)).toBe('order 8');
  await expect(card).toHaveCount(0);

  await page.locator('app-files-panel .node', { hasText: 'repo' }).first().click({ button: 'right' });
  await expect(page.locator('.ctx-menu button', { hasText: 'Open in system terminal' })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('files-menu.png'), animations: 'disabled' });
  await page.locator('.ctx-menu button', { hasText: /^\s*Open in terminal\s*$/ }).click();
  await expect(frame.locator('.term-tab')).toHaveCount(2);
  const second = frame.locator('.term-pane:visible .term-screen').first();
  await expect(second.locator('.xterm')).toBeVisible();
  await answers(page, second, path.join(vaultDir, 'repo', 'here.txt'));
});

/** Moves over the first rows until a link is under the pointer. */
async function findLink(page: Page, screen: Locator, x: number): Promise<{ x: number; y: number }> {
  const box = (await screen.locator('.xterm-screen').boundingBox())!;
  let at = { x: 0, y: 0 };
  await expect(async () => {
    for (let y = box.y + 6; y < box.y + Math.min(box.height, 140); y += 8) {
      at = { x: box.x + x, y };
      // Off and back: the answer about a file comes a moment after the pointer.
      await page.mouse.move(at.x, at.y + 200);
      await page.mouse.move(at.x, at.y, { steps: 2 });
      await page.waitForTimeout(150);
      if (await screen.locator('.xterm-cursor-pointer').count()) return;
    }
    throw new Error('no link under the pointer');
  }).toPass({ timeout: 20_000 });
  return at;
}

test('a file named with its line opens at that line with Ctrl and a click, and only a file of the workspace is a link', async ({ page, vaultDir }) => {
  test.setTimeout(150_000);
  const source = path.join(vaultDir, 'repo', 'src dir', 'app.ts');
  fs.mkdirSync(path.dirname(source), { recursive: true });
  fs.writeFileSync(source, 'const one = 1;\nconst two = 2;\nconst total: string = one + two;\nexport {};\n');
  // As a compiler prints it: the whole path, with the drive letter on Windows, and spaces in it.
  fs.writeFileSync(path.join(vaultDir, 'build.txt'), `${source}(3,7): error TS2322: Type 'number' is not assignable to type 'string'.\r\n`);
  fs.writeFileSync(path.join(vaultDir, 'outside.txt'), `${WINDOWS ? 'C:\\Windows\\System32\\drivers\\etc\\hosts' : '/etc/hosts'}:3: no\r\n`);
  const screen = await ready(page, vaultDir);

  await run(page, screen, WINDOWS ? 'cls && type outside.txt' : 'clear && cat outside.txt');
  await page.waitForTimeout(1_500);
  await expect(findLink(page, screen, 60)).rejects.toThrow('no link');

  await run(page, screen, WINDOWS ? 'cls && type build.txt' : 'clear && cat build.txt');
  await page.waitForTimeout(1_500);
  const at = await findLink(page, screen, 60);
  await page.screenshot({ path: test.info().outputPath('file-link.png'), animations: 'disabled' });
  const tab = page.locator(tabSelector()).filter({ hasText: 'app.ts' });
  await page.mouse.click(at.x, at.y);
  await page.waitForTimeout(500);
  await expect(tab).toHaveCount(0);
  await page.keyboard.down('Control');
  await page.mouse.click(at.x, at.y);
  await page.keyboard.up('Control');
  await expect(tab).toHaveCount(1);
  await expect(page.locator('app-editor .cm-activeLine')).toHaveText('const total: string = one + two;');
  await page.screenshot({ path: test.info().outputPath('file-open.png'), animations: 'disabled' });
});
