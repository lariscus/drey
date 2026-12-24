import * as fs from 'node:fs';
import * as path from 'node:path';
import { expect, test } from './fixtures/drey';
import { CAPTURE_OFF, press, slipShown, standInForSystem } from './fixtures/quick-capture';
import { tabSelector } from './fixtures/tabs';

/**
 * Quick capture: the key opens a slip over the program in front, and what is written on it lands in today's note with
 * the time. The key, the clipping function and the clipboard are stand-ins (`fixtures/quick-capture.ts`).
 */

/** A 1x1 PNG. */
const CLIPPING = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+P+/HgAFhAJ/wlseKgAAAABJRU5ErkJggg==';

function todayIn(vaultDir: string): string {
  const now = new Date();
  const [y, m, d] = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((part) => String(part).padStart(2, '0'));
  return path.join(vaultDir, 'daily', y!, m!, `${y}-${m}-${d}.md`);
}

const read = (file: string): string => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '');

test.describe('the slip', () => {
  test.use({ appConfig: { ...CAPTURE_OFF, daily: { openOnStartup: false } } });

  test('takes a text and a clipping into today’s note and leaves the main window where it is', async ({ electronApp, page, vaultDir }) => {
    await standInForSystem(electronApp, page, CLIPPING);
    await electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((win) => win.webContents.getURL().startsWith('app://app/'))!.minimize());

    const slip = await press(electronApp);
    await expect(slip.locator('#text')).toBeFocused();
    await expect(slip.locator('#save')).toBeDisabled();
    await slip.keyboard.type('Ask Mira about the invoice');
    await slip.keyboard.press('Enter');
    await slip.keyboard.type('before Friday');

    const before = await slip.locator('#text').boundingBox();
    await slip.locator('#clip').click();
    await expect(slip.locator('#picture')).toHaveAttribute('src', /^data:image\/png/);
    expect(await slip.locator('#text').boundingBox()).toEqual(before);
    await expect.poll(() => slipShown(electronApp)).toBe(true);

    await slip.keyboard.press('Control+Enter');
    await expect.poll(() => slipShown(electronApp)).toBe(false);

    const note = todayIn(vaultDir);
    expect(read(note)).toMatch(/\n## \d\d:\d\d\nAsk Mira about the invoice\nbefore Friday\n\n!\[\]\(attachments\/[\w-]+\.png\)\n$/);
    expect(read(note).match(/^## /gm)).toHaveLength(1);
    const picture = /\((attachments\/[^)]+)\)/.exec(read(note))![1]!;
    expect(fs.readFileSync(path.join(path.dirname(note), picture)).toString('base64')).toBe(CLIPPING);
    const minimized = await electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((win) => [new URL(win.webContents.getURL()).host, win.isMinimized()]));
    expect(Object.fromEntries(minimized)).toEqual({ app: true, 'quick-capture': false });

    // The next slip is empty, and a second entry goes below the first.
    await press(electronApp);
    await expect(slip.locator('#text')).toHaveValue('');
    await expect(slip.locator('#picture')).toBeHidden();
    await slip.keyboard.type('Second');
    await slip.keyboard.press('Control+Enter');
    await expect.poll(() => read(note)).toMatch(/before Friday\n\n!\[\]\(.+\)\n\n## \d\d:\d\d\nSecond\n$/);
  });

  test('keeps the text on Escape and when saving fails, and reaches nothing but its own channels', async ({ electronApp, page, vaultDir }) => {
    await standInForSystem(electronApp, page, null);
    const slip = await press(electronApp);
    await slip.keyboard.type('Not lost');
    await slip.keyboard.press('Escape');
    await expect.poll(() => slipShown(electronApp)).toBe(false);
    await press(electronApp);
    await expect(slip.locator('#text')).toHaveValue('Not lost');

    // A second press while it is open leaves it as it is.
    await slip.keyboard.type('!');
    await press(electronApp);
    await expect(slip.locator('#text')).toHaveValue('Not lost!');

    // A file stands where the folder of the daily notes would be.
    fs.writeFileSync(path.join(vaultDir, 'daily'), '');
    await slip.keyboard.press('Control+Enter');
    await expect(slip.locator('#problem')).toHaveText(/^Not saved: /);
    expect(await slipShown(electronApp)).toBe(true);
    await expect(slip.locator('#text')).toHaveValue('Not lost!');
    fs.rmSync(path.join(vaultDir, 'daily'));

    const reach = await slip.evaluate(async () => ({
      drey: 'dreyApi' in window,
      node: 'require' in window || 'process' in window,
      own: Object.keys((window as unknown as { captureApi: object }).captureApi).sort(),
      fetched: await fetch('app://app/index.html').then(
        () => true,
        () => false,
      ),
      opened: window.open('https://example.invalid/') !== null,
    }));
    expect(reach).toEqual({
      drey: false,
      node: false,
      own: ['clip', 'close', 'keep', 'load', 'onClipping', 'onShown', 'openNote', 'removeClipping', 'save', 'tags'],
      fetched: false,
      opened: false,
    });

    await slip.keyboard.press('Control+Enter');
    await expect.poll(() => read(todayIn(vaultDir))).toMatch(/## \d\d:\d\d\nNot lost!\n$/);
  });
});

test.describe('tags on the slip', () => {
  test.use({ appConfig: { ...CAPTURE_OFF, daily: { openOnStartup: false } }, seedVault: { 'garden.md': '# Garden\n\n## Beds #seeds\n\n## Fence #sealing\n\n## Shed #seeds\n' } });

  test('a # suggests the vault’s tags, and Enter with a closed list is a new line', async ({ electronApp, page, vaultDir }) => {
    await standInForSystem(electronApp, page, null);
    const slip = await press(electronApp);
    const field = slip.locator('#text');
    await slip.keyboard.type('Order #se');
    await expect(slip.getByRole('option')).toHaveText(['#seeds2×', '#sealing1×']);
    await expect(field).toHaveAttribute('aria-activedescendant', 'tag-0');

    // The first Escape closes the list only.
    await slip.keyboard.press('Escape');
    await expect(slip.getByRole('listbox')).toBeHidden();
    expect(await slipShown(electronApp)).toBe(true);
    await slip.keyboard.type('a');
    await slip.keyboard.press('Enter');
    await expect(field).toHaveValue('Order #sealing ');
    await expect(slip.getByRole('listbox')).toBeHidden();

    // Written out, a tag leaves Enter to the line; so does a closed list.
    await slip.keyboard.type('and #seeds');
    await expect(slip.getByRole('option')).toHaveCount(1);
    await slip.keyboard.press('Enter');
    await slip.keyboard.type('today');
    await slip.keyboard.press('Enter');
    await slip.keyboard.press('Control+Enter');
    await expect.poll(() => read(todayIn(vaultDir))).toMatch(/## \d\d:\d\d\nOrder #sealing and #seeds\ntoday\n$/);
  });
});

test.describe('today’s note is open', () => {
  test.use({ appConfig: { ...CAPTURE_OFF, daily: { openOnStartup: true } } });

  test('an entry reaches the open note, and unsaved text beside it stays', async ({ electronApp, page, vaultDir }) => {
    await standInForSystem(electronApp, page, null);
    const note = todayIn(vaultDir);
    const editor = page.locator('app-editor .cm-content').first();
    const capture = async (text: string): Promise<void> => {
      const slip = await press(electronApp);
      await slip.keyboard.type(text);
      await slip.keyboard.press('Control+Enter');
      await expect.poll(() => slipShown(electronApp)).toBe(false);
    };

    // The draft of the start, untouched: the file is made and the tab follows it.
    await capture('Into the draft');
    await expect(editor).toContainText('Into the draft');
    await expect(page.locator(tabSelector(' .dirty'))).toHaveCount(0);

    // With unsaved text the entry joins it and nothing is saved for him.
    await editor.click();
    await page.keyboard.press('Control+End');
    await page.keyboard.type('typed and not saved');
    await expect(page.locator(tabSelector(' .dirty'))).toHaveCount(1);
    const saved = read(note);
    await capture('Beside unsaved text');
    await expect(editor).toContainText('typed and not saved');
    await expect(editor).toContainText('Beside unsaved text');
    expect(read(note)).toBe(saved);

    await editor.click();
    await page.keyboard.press('ControlOrMeta+s');
    await expect(page.locator(tabSelector(' .dirty'))).toHaveCount(0);
    expect(read(note)).toMatch(/Into the draft\n(.*\n)*.*typed and not saved\n(.*\n)*## \d\d:\d\d\nBeside unsaved text\n$/);
  });
});
