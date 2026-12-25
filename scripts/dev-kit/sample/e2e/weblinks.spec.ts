import path from 'node:path';
import { expect, test } from '@drey/e2e';
import { expectActiveNote } from '@drey/e2e/active-note';
import { showDockPanel } from '@drey/e2e/dock-panel';

test.use({
  extraPluginDir: path.resolve('dist'),
  launchFiles: [{ dir: 'vault', name: 'plan.md', content: '# Plan\n\nread https://example.org/guide\n' }],
});

test('lists the links of the open note, and those of a note of the vault through the main side', async ({ page }) => {
  await expectActiveNote(page, 'plan.md');
  await showDockPanel(page, 'weblinks', 'Web links');
  await expect(page.locator('.weblinks-link')).toHaveText(['example.org/guide']);
  const listed = await page.evaluate(() => (globalThis as unknown as { dreyApi: { invokePlugin(...call: unknown[]): Promise<unknown> } }).dreyApi.invokePlugin('weblinks', 'linksInFile', 'plan.md'));
  expect(listed).toEqual([{ url: 'https://example.org/guide', under: 'Plan' }]);
});
