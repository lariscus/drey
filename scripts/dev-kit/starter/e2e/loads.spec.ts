import path from 'node:path';
import { expect, test } from '@drey/e2e';

test.use({ extraPluginDir: path.resolve('dist') });

test('Drey loads the plugin', async ({ page }) => {
  const plugins = await page.evaluate(() => (globalThis as unknown as { dreyApi: { listPlugins(): Promise<{ id: string; status: string }[]> } }).dreyApi.listPlugins());
  expect(plugins.find(({ id }) => id === '{{id}}')?.status).toBe('active');
});
