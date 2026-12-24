import { test, expect, type Page } from './fixtures/drey';

/**
 * ADR-0010: Settings has no Save and no Discard. A change
 * applies as it is made and saves itself a moment later. Board 7g draws no
 * footer and no Close button: Escape (or a click beside the panel) leaves.
 */
const accentVar = (page: Page): Promise<string> =>
  page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue('--accent').trim().toLowerCase(),
  );

/** A chord pressed while the window is still starting is lost: press it again until Settings stands. */
async function openSettings(page: Page): Promise<void> {
  await expect(async () => {
    await page.keyboard.press('Control+,');
    await expect(page.locator('app-settings')).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
}

async function openAppearance(page: Page): Promise<void> {
  await openSettings(page);
  await page.locator('app-settings .category', { hasText: 'Appearance' }).click();
  await expect(page.locator('app-settings-appearance')).toBeVisible();
}

/** The stored config, read back over IPC -- what a restart would start on. */
const storedConfig = (page: Page): Promise<{ appearance: { accent: string }; daily: { dir: string } }> =>
  page.evaluate(() => window.dreyApi.getConfig());

test('Appearance: a change applies at once, saves itself and survives closing', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await openAppearance(page);

  await expect.poll(() => accentVar(page)).toBe('#6eaff7'); // default = the Dark mode's own accent (System, OS dark)
  // No footer, no Save, no Discard, no Close button (board 7g).
  await expect(page.locator('app-settings .actions-bar, app-settings .close')).toHaveCount(0);

  // Pick "Sage" -> shows immediately and reaches disk without a Save click.
  await page.locator('app-settings .swatch[title="Sage"]').click();
  await expect.poll(() => accentVar(page)).toBe('#7d8f6e');
  await expect.poll(async () => (await storedConfig(page)).appearance.accent).toBe('sage');

  await page.keyboard.press('Escape');
  await expect(page.locator('app-settings')).toHaveCount(0);
  expect(await accentVar(page)).toBe('#7d8f6e');

  // And it sticks on the next open.
  await openAppearance(page);
  await expect(page.locator('app-settings .swatch[title="Sage"]')).toHaveClass(/active/);
});

test('Settings: a typed value is stored when the field is left, not per keystroke', async ({
  page,
}) => {
  await openSettings(page);
  await page.locator('app-settings .category', { hasText: 'Daily notes' }).click();
  const dir = page.locator('app-settings-daily input[type="text"]');

  await dir.fill('Jour');
  await page.waitForTimeout(900); // well past the automatic-save delay
  expect((await storedConfig(page)).daily.dir).toBe('daily'); // half-typed: not stored

  await dir.fill('Journal');
  await dir.press('Enter');
  await expect.poll(async () => (await storedConfig(page)).daily.dir).toBe('Journal');

  // Closing stores what is still in a focused field.
  await dir.fill('Diary');
  await page.keyboard.press('Escape');
  await expect(page.locator('app-settings')).toHaveCount(0);
  expect((await storedConfig(page)).daily.dir).toBe('Diary');
});

/**
 * req-500: the theme setting is System (the default, follows the operating
 * system), Dark or Light; the service writes the resolved mode onto
 * `data-theme` and the stylesheet's two token sets do the rest.
 */
test('Appearance: theme picker switches Dark and Light and persists', async ({ page }) => {
  const dataTheme = (): Promise<string | null> =>
    page.evaluate(() => document.documentElement.getAttribute('data-theme'));
  const editorBg = (): Promise<string> =>
    page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--bg-editor').trim());
  const select = page.locator('app-settings-appearance select#app-theme');

  // The daily note opens after the first paint and takes the active tab; let it land first.
  await expect(page.locator('app-editor .cm-content').first()).toBeVisible();
  await openAppearance(page);
  await expect(select).toHaveValue('system'); // the fresh-install default
  await page.emulateMedia({ colorScheme: 'light' });
  await expect.poll(dataTheme).toBe('light'); // System follows the OS
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect.poll(dataTheme).toBe('dark');

  await select.selectOption('light');
  await expect.poll(dataTheme).toBe('light');
  expect(await editorBg()).toBe('#fbfbfa');
  await expect.poll(() => accentVar(page)).toBe('#0064b5'); // the mode's own accent

  await page.keyboard.press('Escape');
  await expect(page.locator('app-settings')).toHaveCount(0);
  expect(await dataTheme()).toBe('light'); // stuck after closing
  const stored = (await storedConfig(page)) as unknown as { appearance: { theme: string } };
  expect(stored.appearance.theme).toBe('light');

  await openAppearance(page);
  await select.selectOption('dark');
  await expect.poll(dataTheme).toBe('dark');
  expect(await editorBg()).toBe('#0f1012'); // req-592: Dark a step darker; req-713 one more
  await expect.poll(() => accentVar(page)).toBe('#6eaff7');
});
