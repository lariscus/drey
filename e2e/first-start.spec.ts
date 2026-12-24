import * as fs from 'node:fs';
import * as path from 'node:path';
import { test, expect, waitForStartup } from './fixtures/drey';

/** The way of a new user: the empty window, a new folder, the first words in today's note. */

test.use({ seedVault: null });

test('New folder leads to a saved line under the time heading of the first daily note', async ({ page }) => {
  await page.locator('[data-action="first-new"]').click();
  const dialog = page.locator('app-new-workspace-dialog .dialog');
  await expect(dialog.locator('[data-field="name"]')).toBeFocused();
  await page.keyboard.type('My notes');
  await Promise.all([page.waitForEvent('load'), dialog.locator('[data-action="create"]').click()]);
  await waitForStartup(page);

  // No click: the caret is already where one writes.
  await expect(page.locator('app-editor .cm-content')).toBeFocused();
  await page.keyboard.type('My first line');
  await page.keyboard.press('ControlOrMeta+s');

  const folder = path.join((await page.evaluate(() => window.dreyApi.getWorkspaces())).newWorkspacesIn, 'My notes', 'daily');
  const saved = (): string => {
    const files = fs.existsSync(folder) ? fs.readdirSync(folder, { recursive: true, encoding: 'utf-8' }).filter((file) => file.endsWith('.md')) : [];
    return files.map((file) => fs.readFileSync(path.join(folder, file), 'utf-8').replace(/\r\n/g, '\n')).join('');
  };
  await expect.poll(saved).toMatch(/\n# \d{4}-\d{2}-\d{2}\n\n## \d{2}:\d{2}\nMy first line\n?$/);
});
