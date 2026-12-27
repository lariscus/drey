import * as fs from 'node:fs';
import * as path from 'node:path';
import { _electron, type ElectronApplication, type Locator, type Page } from '@playwright/test';
import { test, expect, reloadApp, waitForStartupReady } from './fixtures/drey';
import { PLUGIN_API_VERSION } from '../shared/plugin-api/versions';

/** A half-written field of a plugin's panel: a reload and a quit ask nothing, and the text is there again. */
const MANIFEST = { id: 'e2e-drafts', name: 'Drafts', version: '1.0.0', apiVersion: PLUGIN_API_VERSION.major, requires: { sdk: '1.262' }, renderer: 'renderer/index.js' };

const RENDERER_JS = `
export default {
  activate(api) {
    api.ui.registerWidget({
      id: 'e2e-drafts', title: 'Drafts', defaultDock: 'left', defaultOpen: true, defaultFlex: 120,
      mount(body) {
        const field = document.createElement('textarea');
        field.addEventListener('input', () => api.drafts.keep('field', field.value));
        void api.drafts.read('field').then((text) => {
          field.value = text ?? '';
          field.setAttribute('data-e2e-draft', '');
        });
        body.appendChild(field);
        return () => undefined;
      },
    });
  },
};
`;

test.use({
  extraPluginDir: async ({}, use, testInfo) => {
    const root = path.join(testInfo.outputDir, 'extra-plugins');
    const dir = path.join(root, MANIFEST.id);
    fs.mkdirSync(path.join(dir, 'renderer'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'plugin.json'), JSON.stringify(MANIFEST));
    fs.writeFileSync(path.join(dir, 'renderer', 'index.js'), RENDERER_JS);
    await use(root);
  },
});

const field = (page: Page): Locator => page.locator('[data-e2e-draft]');

async function startAgain(userDataDir: string, env: Record<string, string>): Promise<{ readonly app: ElectronApplication; readonly page: Page }> {
  const app = await _electron.launch({ args: [path.resolve(__dirname, '..'), `--user-data-dir=${userDataDir}`], env });
  const isMain = (candidate: Page): boolean => candidate.url().startsWith('app://');
  const page = app.windows().find(isMain) ?? (await app.waitForEvent('window', { predicate: isMain, timeout: 60_000 }));
  await waitForStartupReady(page, app);
  return { app, page };
}

test('is there again after a reload and after a quit, and nothing is asked', async ({ electronApp, page, userDataDir }) => {
  test.setTimeout(180_000);
  await field(page).fill('half');
  await reloadApp(page);
  await expect(field(page)).toHaveValue('half');

  // The quit follows the last key at once: the draft is not on disk yet.
  const env = await electronApp.evaluate(() => ({ ...process.env }) as Record<string, string>);
  const gone = electronApp.waitForEvent('close');
  await field(page).fill('half a sentence');
  await electronApp.evaluate(({ app }) => void setTimeout(() => app.quit(), 0));
  await gone;

  const again = await startAgain(userDataDir, env);
  try {
    await expect(field(again.page)).toHaveValue('half a sentence');
  } finally {
    await again.app.close();
  }
});
