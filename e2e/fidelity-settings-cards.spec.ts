import * as fs from 'node:fs';
import * as path from 'node:path';
import { test, expect, type Page } from './fixtures/drey';

/**
 * req-491: Settings as cards
 * (Anthrazit, the default theme). Measures what the board fixes -- the nav groups, the card,
 * the row, the faint line, the switch -- and writes screenshots of the Vault page and of
 * Panels and plugins to `test-results/fidelity/` for the side-by-side with the board.
 */
const OUT = path.resolve(__dirname, '..', 'test-results', 'fidelity');

test.use({ launchArgs: ['--force-device-scale-factor=1'], appConfig: { spellcheck: { enabled: false } } });

const style = (page: Page, selector: string, props: readonly string[]): Promise<Record<string, string>> =>
  page.locator(selector).first().evaluate((el, names) => {
    const cs = getComputedStyle(el);
    return Object.fromEntries(names.map((n) => [n, cs.getPropertyValue(n)]));
  }, props);

const token = (page: Page, name: string): Promise<string> =>
  page.evaluate((n) => {
    const probe = document.createElement('div');
    probe.style.background = `var(${n})`;
    document.body.append(probe);
    const value = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return value;
  }, name);

async function openPage(page: Page, label: string): Promise<void> {
  await page.locator('app-settings .category', { hasText: label }).first().click();
  await expect(page.locator('app-settings .pane-head h2').first()).toHaveText(label);
}

test('req-491: Settings pages are cards of rows, the nav splits Core and Plugins', async ({ page }) => {
  fs.mkdirSync(OUT, { recursive: true });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.keyboard.press('Control+,');
  await expect(page.locator('app-settings')).toBeVisible();
  // The board draws the tab alone: both side docks folded.
  await page.keyboard.press('Control+b');
  await page.keyboard.press('Control+Alt+b');

  // Nav: the search on top, then Core, then Plugins headed by Panels and plugins; About last.
  const nav = page.locator('app-settings nav.categories');
  await expect(nav.locator(':scope > :first-child')).toHaveClass(/searchbar/);
  await expect(nav.locator('.group-head')).toHaveText(['Core', 'Plugins', '']);
  const order = await nav.locator('.category .label, .group-head').allTextContents();
  const plugins = order.indexOf('Plugins');
  expect(order.indexOf('Workspace')).toBeLessThan(plugins);
  expect(order[plugins + 1]).toBe('Panels and plugins');
  expect(order.at(-1)).toBe('About');
  for (const gone of ['LLM', 'Assistant tools', 'Updates', 'Git', 'Tasks', 'Diagrams']) {
    expect(order).not.toContain(gone);
  }
  expect(await style(page, 'app-settings nav.categories', ['background-color'])).toEqual({
    'background-color': await token(page, '--surface-chrome'),
  });

  // Workspace (req-602): without a workspace, four section heads over the four cards and the workspace list.
  await openPage(page, 'Workspace');
  const pane = page.locator('app-settings app-settings-vault');
  await expect(pane.locator('.sc-head')).toHaveText(['External changes', 'Links', 'History', 'Note folders']);
  await expect(pane.locator('.sc-card')).toHaveCount(5);

  const card = await style(page, 'app-settings-vault .sc-card', ['background-color', 'border-radius', 'border-top-width', 'padding-left']);
  expect(card).toEqual({
    'background-color': await token(page, '--surface-chrome'),
    'border-radius': '10px',
    'border-top-width': '0px',
    'padding-left': '18px',
  });
  const row = await style(page, 'app-settings-vault .sc-row', ['min-height', 'padding-top', 'column-gap']);
  expect(row).toEqual({ 'min-height': '52px', 'padding-top': '14px', 'column-gap': '24px' });
  // The faint line sits between rows only.
  const lines = await pane.locator('.sc-card').nth(2).locator('.sc-row').evaluateAll((rows) =>
    rows.map((r) => getComputedStyle(r).borderTopWidth),
  );
  expect(lines).toEqual(['0px', '1px']);
  // Name 14 / 400 in full ink (the chrome text since req-726), the one description line in the quieter ink.
  expect(await style(page, 'app-settings-vault .sc-name', ['font-size', 'font-weight'])).toEqual({ 'font-size': '14px', 'font-weight': '400' });
  expect(await style(page, 'app-settings-vault .sc-head', ['font-size', 'font-weight'])).toEqual({ 'font-size': '14px', 'font-weight': '600' });

  // The switch: 36 x 20, on = the accent.
  const sw = pane.locator('input.sc-switch[role="switch"]').first();
  const box = await sw.boundingBox();
  expect([box?.width, box?.height]).toEqual([36, 20]);
  if (!(await sw.isChecked())) {
    await sw.click();
  }
  await expect.poll(async () => (await style(page, 'app-settings-vault input.sc-switch:checked', ['background-color']))['background-color']).toBe(
    await token(page, '--accent'),
  );
  await page.mouse.move(0, 0);
  await page.screenshot({ path: path.join(OUT, 'settings-cards.vault.png') });

  // Panels and plugins carries the small plugins' sections.
  await openPage(page, 'Panels and plugins');
  await page.mouse.move(0, 0);
  const heads = await page.locator('app-settings app-settings-dock-widgets .sc-head > span').allTextContents();
  expect(heads.map((h) => h.trim())).toEqual(expect.arrayContaining(['Panels', 'Plugins', 'Diagrams', 'Git', 'Tasks']));
  await page.screenshot({ path: path.join(OUT, 'settings-cards.plugins.png') });
  await page.locator('app-settings .section-entry', { hasText: 'Diagrams' }).click();
  await page.waitForTimeout(400);
  await page.mouse.move(0, 0);
  await page.screenshot({ path: path.join(OUT, 'settings-cards.small-plugins.png') });

  // Pia's page: her switch, name and parts. The model has a page of its own.
  await openPage(page, 'Pia');
  await expect(page.locator('app-settings-assistant .sc-head > span').first()).toHaveText('Pia');
  await page.mouse.move(0, 0);
  await page.screenshot({ path: path.join(OUT, 'settings-cards.assistant.png') });

  // An old id still opens where its settings live now.
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await page.locator('app-settings .search').fill('LLM');
  await expect(page.locator('app-settings .result').first()).toContainText('AI model');
});
