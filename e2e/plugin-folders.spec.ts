import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { Locator } from '@playwright/test';
import { expect, test, type ElectronApplication, type Page } from './fixtures/drey';
import { ensureOut, OUT } from './fixtures/fidelity-desk';

/**
 * Settings, Assistant, Plugin folders (ADR-0204): a folder is read before he agrees, stays in force when it changes or
 * goes, and is taken out again. With `DREY_FIDELITY_SHOTS=1` it writes the pictures.
 */
const FIXTURE = path.resolve(__dirname, '..', 'electron', 'agent-plugins', 'fixture');
const SCHEMA = 'https://agent-plugins.org/schemas/1.1.0';

test.use({
  launchArgs: ['--force-device-scale-factor=1'],
  appConfig: {
    plugins: { disabled: ['sample', 'tickets', 'browser', 'drawio', 'ocr'] },
    tools: { abilities: { 'words/translate': { approval: 'allow', tool: 'Translate a text', plugin: 'Translator' }, 'parcels/look': { approval: 'allow', tool: 'Look up a parcel', plugin: 'Parcel tracker' } } },
  } as never,
});

let root = '';
test.beforeAll(() => void (root = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-plugins-'))));
// After the app: a server that still runs holds its folder.
test.afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

const json = (value: unknown): string => JSON.stringify(value, null, 2);
const write = (folder: string, name: string, text: string): void => {
  const file = path.join(root, folder, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};
const skill = (folder: string, name: string, line: string, body: string): void => write(folder, `skills/${name}/SKILL.md`, `---\nname: ${name}\ndescription: ${line}\n---\n${body}\n`);
const servers = (folder: string, entries: object): void => write(folder, 'mcp.json', json({ $schema: `${SCHEMA}/mcp.schema.json`, mcpServers: entries }));
const head = (folder: string, displayName: string, description?: string): void => write(folder, 'plugin.json', json({ $schema: `${SCHEMA}/plugin.schema.json`, name: folder, displayName, description }));

/** The four folders of the approved picture. The first is the one a unit spec starts for real, with an address beside. */
function seed(): void {
  fs.cpSync(FIXTURE, path.join(root, 'tide-table'), { recursive: true });
  head('tide-table', 'Tide table', 'High and low water for harbours.');
  servers('tide-table', { times: { type: 'stdio', command: 'node', args: ['${PLUGIN_ROOT}/tides.mjs'], env: { CACHE: '${PLUGIN_DATA}/tides.json' } }, harbours: { type: 'streamable-http', url: 'https://harbours.example/mcp' } });
  write('tide-table', 'hooks.json', '{}');
  head('invoice-helper', 'Invoice helper');
  skill('invoice-helper', 'invoices', 'Checks an invoice.', '# Invoices\n\nCheck the total and the due date.');
  servers('invoice-helper', { ledger: { type: 'streamable-http', url: 'https://ledger.example/mcp' } });
  head('style-check', 'Style check');
  skill('style-check', 'style', 'Checks a text.', '# Style\n\nShort sentences.');
  head('bird-names', 'Bird names');
  ['garden', 'shore', 'wood'].forEach((name) => skill('bird-names', name, `Birds of the ${name}.`, `# ${name}\n\nName the bird.`));
}

const pick = (app: ElectronApplication, folder: string): Promise<void> =>
  app.evaluate(({ dialog }, chosen) => {
    dialog.showOpenDialog = (() => Promise.resolve({ canceled: false, filePaths: [chosen] })) as typeof dialog.showOpenDialog;
  }, path.join(root, folder));

async function section(page: Page, name: string): Promise<void> {
  const entry = page.locator('app-settings .section-entry', { hasText: name });
  if (!(await entry.isVisible())) {
    await page.locator('app-settings .category', { hasText: 'Assistant' }).click();
  }
  await entry.click();
}

async function shot(page: Page, name: string): Promise<void> {
  if (process.env['DREY_FIDELITY_SHOTS'] !== '1') {
    return;
  }
  ensureOut();
  for (const scheme of ['dark', 'light'] as const) {
    await page.evaluate((mode) => document.documentElement.setAttribute('data-theme', mode), scheme);
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(OUT, `plugin-folders-${name}-${scheme}.png`) });
  }
}

test('a folder is read before he agrees, stays in force when it changes or goes, and is taken out again', async ({ page, electronApp }) => {
  seed();
  const list = page.locator('app-settings-plugin-folders');
  const act = (name: string): Locator => page.locator(`app-settings [data-action="${name}"]`);
  const row = (name: string): Locator => list.locator(`[data-folder="${name}"]`);
  const skills = page.locator('app-settings-skills tbody tr', { hasText: 'From the plugin' });
  await electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1300, 1150));
  for (const side of ['left', 'right']) {
    await page.locator(`app-titlebar button[aria-label="Hide ${side} dock"]`).click();
  }
  await page.keyboard.press('Control+,');
  await section(page, 'Plugin folders');

  await pick(electronApp, 'tide-table');
  await act('add-folder').click();
  await expect(page.getByText('Name the harbour and give the times in local time.')).toBeVisible();
  expect(await page.evaluate(() => window.dreyApi.listAgentPlugins())).toEqual([]);
  await shot(page, 'add');
  await act('agree').click();
  await expect(row('tide-table')).toContainText('1 skill, 2 servers');

  for (const folder of ['invoice-helper', 'style-check', 'bird-names']) {
    await pick(electronApp, folder);
    await act('add-folder').click();
    await act('agree').click();
    await expect(row(folder)).toBeVisible();
  }
  await expect(skills).toHaveCount(6);

  skill('invoice-helper', 'invoices', 'Checks an invoice.', '# Invoices\n\nCheck the total, the due date and the bank account.');
  skill('invoice-helper', 'reminders', 'Writes a payment reminder.', '# Reminders\n\nFriendly, three sentences at most.');
  servers('invoice-helper', { ledger: { type: 'streamable-http', url: 'https://eu.ledger.example/mcp' } });
  fs.rmSync(path.join(root, 'style-check'), { recursive: true });
  await row('bird-names').getByRole('switch').click();
  await expect(row('invoice-helper')).toContainText('The folder has changed.');
  await expect(row('style-check')).toContainText('The folder is gone.');
  await row('tide-table').locator('.fold').click();
  await row('tide-table').locator('select').first().selectOption('allow');
  await section(page, 'Plugin folders');
  await shot(page, 'list');

  await act('show-changes').click();
  await expect(page.locator('app-settings [data-change]')).toHaveCount(3);
  await shot(page, 'changes');
  await act('agree').click();
  await expect(row('invoice-helper')).toContainText('2 skills, 1 server');

  await row('tide-table').locator('[data-action="remove"]').click();
  await expect(row('tide-table')).toHaveCount(0);
  expect(fs.existsSync(path.join(root, 'tide-table', 'plugin.json'))).toBe(true);

  await section(page, 'Web');
  await page.getByText('Always allowed').scrollIntoViewIfNeeded();
  await shot(page, 'web');
  await expect(page.locator('app-settings-tools').getByText('Parcel tracker')).toBeVisible();
});
