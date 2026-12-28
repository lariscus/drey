/** Handbook: the settings pages and the access card of a workspace. */
import type { Page } from '@playwright/test';
import { workerPort } from '../fixtures/worker-port';
import { around, expect, makeWorkspaces, parkMouse, restart, shoot, test, type Frame } from './stage';

/** Narrower than the other pictures and without the left dock: a settings page is read row by row. */
const FRAME: Frame = { width: 1100, height: 900 };

const PORT = workerPort(27700);

test.use({
  appConfig: {
    spellcheck: { enabled: false },
    llm: { enabled: true, provider: 'lmstudio', baseUrl: 'http://127.0.0.1:9/v1', apiKey: null, model: 'qwen3-14b', mayReadPrivate: false },
    // A port of its own: 4319 may be held by the Drey the person runs.
    mcp: {
      enabled: true,
      httpEnabled: true,
      httpPort: PORT,
      askKey: true,
      keys: [
        { name: 'Claude Desktop', key: 'shown-as-dots', lastUsed: '2026-12-22' },
        { name: 'Cursor', key: 'dots-as-well', lastUsed: null },
      ],
    },
  },
});

const settings = (page: Page) => page.locator('app-settings');

async function category(page: Page, label: string): Promise<void> {
  await settings(page).locator('.category', { hasText: label }).first().click();
  await parkMouse(page);
  await page.waitForTimeout(500);
}

/** The Settings screen alone: the list of pages and the page. */
async function screen(page: Page, name: string): Promise<void> {
  await shoot(page, name, await around(page, 0, settings(page)));
}

async function openSettings(page: Page): Promise<void> {
  await makeWorkspaces(page, FRAME);
  await page.keyboard.press('Control+B');
  await page.keyboard.press('Control+Alt+B');
  await page.keyboard.press('Control+,');
  await expect(settings(page).locator('.category').first()).toBeVisible();
}

test('handbook: assistant and MCP pages', async ({ page }) => {
  await openSettings(page);
  await category(page, 'Assistant');
  await settings(page).locator('.section-entry', { hasText: 'Model' }).click();
  // The address shown is the provider's usual one; the launch points nowhere, so that no program here is asked.
  const address = settings(page).locator('#llm-base-url');
  await expect(address).toHaveValue('http://127.0.0.1:9/v1');
  await address.evaluate((input: HTMLInputElement) => (input.value = 'http://localhost:1234/v1'));
  await screen(page, 'settings-llm');

  await settings(page).locator('.section-entry', { hasText: 'Profiles' }).click();
  await settings(page).locator('[data-action="new-profile"]').click();
  await settings(page).locator('#profile-name').fill('Proofreader');
  await settings(page).locator('#profile-name').press('Tab');
  await settings(page).locator('[data-effort="low"]').click();
  await settings(page).locator('#profile-instructions').fill('Correct spelling and grammar. Keep my words and my tone. Name what you changed in one line.');
  await settings(page).locator('#profile-instructions').blur();
  await parkMouse(page);
  await page.waitForTimeout(300);
  await screen(page, 'settings-assistant-profile');
  await settings(page).locator('[data-action="back"]').click();

  await settings(page).getByText('Tools', { exact: true }).first().click();
  await parkMouse(page);
  await page.waitForTimeout(600);
  await screen(page, 'settings-assistant-tools');

  await category(page, 'MCP server');
  // The usual port and the path of an installed Drey, not those of this checkout.
  const bridge = JSON.stringify('C:\\Program Files\\Drey\\resources\\app.asar.unpacked\\dist-electron\\electron\\mcp\\stdio-bridge.js');
  await settings(page).locator('.snippet').evaluate(
    (pre, [path, port]) => {
      pre.textContent = (pre.textContent ?? '').replace(/"[^"]*stdio-bridge\.js"/, path).replace(port, '4319');
    },
    [bridge, String(PORT)] as const,
  );
  await settings(page).locator('input[type="number"]').evaluate((input: HTMLInputElement) => (input.value = '4319'));
  await settings(page).locator('.sc-desc', { hasText: String(PORT) }).evaluate((line, port) => (line.textContent = (line.textContent ?? '').replace(port, '4319')), String(PORT));
  await screen(page, 'settings-mcp');
});

test('handbook: appearance, shortcuts, panels, workspace and the access card', async ({ page }) => {
  await openSettings(page);
  await category(page, 'Appearance');
  await screen(page, 'settings-appearance');
  await category(page, 'Keyboard shortcuts');
  // The quick-capture keys may be taken by a Drey that runs beside these pictures; that line is this machine's.
  await settings(page).getByText('could not claim it').evaluateAll((lines) => lines.forEach((line) => line.remove()));
  await screen(page, 'settings-keyboard-shortcuts');
  await category(page, 'Panels and plugins');
  await screen(page, 'settings-panels-plugins');
  await category(page, 'Workspace');
  await screen(page, 'settings-vault');

  // The access card: what a model may read of this workspace.
  const id = (await page.evaluate(() => window.dreyApi.getWorkspaces())).activeId ?? '';
  await page.evaluate(async (workspace) => {
    const set = (key: string, state: 'open' | 'local' | 'none') => window.dreyApi.updateWorkspace(workspace, { piaChange: { op: 'set', list: key === 'main' ? 'sources' : 'folders', key, state } });
    await set('main', 'open');
    await set('main/Customers', 'local');
    await set('main/Private', 'none');
    await set('main/Contracts', 'none');
  }, id);
  await restart(page, { ...FRAME, height: 1400 });
  await page.keyboard.press('Control+,');
  await category(page, 'Workspace');
  await settings(page).locator('button[data-workspace]', { hasText: 'Nutty Express' }).first().click();
  const card = settings(page).locator('[data-settings-section="pia-access"]');
  await expect(card.locator('[data-pia-entry]')).toHaveCount(4);
  await card.scrollIntoViewIfNeeded();
  await parkMouse(page);
  await shoot(page, 'access-card', await around(page, 8, card));
});
