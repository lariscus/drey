import path from 'node:path';
import { expect, test } from '@drey/e2e';
import { expectActiveNote } from '@drey/e2e/active-note';
import { showDockPanel } from '@drey/e2e/dock-panel';

test.use({
  extraPluginDir: path.resolve('dist'),
  launchFiles: [{ dir: 'vault', name: 'plan.md', content: '# Plan\n\nwrite the plugin\n' }],
});

test('counts the open note, and a note of the vault through the main side', async ({ page }) => {
  await expectActiveNote(page, 'plan.md');
  await showDockPanel(page, 'wordcount', 'Word count');
  await expect(page.locator('.wordcount-line')).toHaveText('4 words under 1 heading');
  const counted = await page.evaluate(() => (globalThis as unknown as { dreyApi: { invokePlugin(...call: unknown[]): Promise<unknown> } }).dreyApi.invokePlugin('wordcount', 'countFile', 'plan.md'));
  expect(counted).toEqual({ words: 4, headings: 1 });
});
