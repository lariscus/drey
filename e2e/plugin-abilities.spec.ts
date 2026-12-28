import { _electron, type ElectronApplication, type Page } from '@playwright/test';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { openAssistant } from './fixtures/assistant-head';
import { expect, test as base, vaultDirOf, waitForStartup } from './fixtures/drey';
import { lastOf, ScriptedModel, type ModelRequest } from './fixtures/scripted-model';
import { workerPort } from './fixtures/worker-port';
import { PLUGIN_API_VERSION } from '../shared/plugin-api/versions';

/**
 * A plugin of somebody else gives the Assistant abilities (ADR-0204), in the built app: a call that changes something
 * waits on a card, his click runs it once, and card and result are there after Drey was ended and started again. What a
 * tab of the plugin shows goes along with a message, and the plugin leads back to the chat that belongs to it.
 */
const OUT = process.env['DREY_BOARD_OUT'] ?? '';
const PORT = workerPort(27511);
const model = new ScriptedModel([
  { name: 'title', when: { noTools: true }, reply: { content: 'Garden' } },
  { name: 'waits', when: { toolResult: /has not run yet/ }, reply: { content: 'It waits for your click.' } },
  { name: 'dig', when: { user: /Dig/, offers: 'garden_dig' }, reply: { toolCalls: [{ name: 'garden_dig', args: { where: 'beside the pond' } }] } },
  { name: 'looked', when: { toolResult: /Six red ones/ }, reply: { content: 'All six roses bloom.' } },
  { name: 'look', when: { user: /How are/, offers: 'garden_look' }, reply: { toolCalls: [{ name: 'garden_look', args: {} }] } },
  { name: 'hello', when: { user: /Hello/ }, reply: { content: 'Hello.' } },
  { name: 'plant', when: { user: /Plant/, offers: 'garden_plant' }, reply: { toolCalls: [{ name: 'garden_plant', args: { what: 'an oak' } }] } },
]);

/** Every run is a line in the file `GARDEN_RUNS`; digging never ends. */
const MAIN = `
const fs = require('node:fs');
const runs = process.env.GARDEN_RUNS;
let trees = 0;
module.exports = { activate(ctx) {
  let changed = () => {};
  const text = (name) => ({ type: 'object', properties: { [name]: { type: 'string' } }, required: [name] });
  ctx.ipc.handle('chat', (id, windowId) => ctx.abilities.openChat('garden', id, windowId));
  ctx.abilities.register({
    id: 'garden', name: 'Garden',
    state: async () => trees + ' trees stand in the garden.',
    onChange: (tell) => { changed = tell; return () => {}; },
    things: {
      read: async (id) => (id === 'garden' ? { title: 'The garden', state: trees === 1 ? '1 tree' : trees + ' trees' } : id === 'bed-1' ? { title: 'The rose bed' } : null),
      ofTab: (key) => (key === 'garden://bed-1' || key === 'beds/rose.md' ? 'bed-1' : null),
      tell: async (id) => (id === 'bed-1' ? 'Six roses, ' + trees + ' oaks beside them.' : null),
      waiting: (ids) => fs.writeFileSync(process.env.GARDEN_WAITS, JSON.stringify(ids)),
    },
    tools: [
      { name: 'garden_plant', title: 'Plant a tree', description: 'Plants a tree.', parameters: text('what'), does: 'changes',
        card: async ({ what }) => ({ title: 'Plant ' + what, button: 'Plant' }),
        run: async ({ what }) => { fs.appendFileSync(runs, 'plant ' + what + '\\n'); trees++; changed(); return { text: 'Planted.', brief: '1 tree planted', shows: ['garden'], files: [] }; } },
      { name: 'garden_dig', title: 'Dig a hole', description: 'Digs a hole.', parameters: text('where'), does: 'changes', outside: 'model',
        run: ({ where }) => { fs.appendFileSync(runs, 'dig ' + where + '\\n'); return new Promise(() => {}); } },
      { name: 'garden_look', title: 'Look at a bed', description: 'Looks at the bed in front.', parameters: { type: 'object', properties: {} }, does: 'reads',
        run: async () => ({ text: 'Six red ones.', files: [], title: 'Looked at the rose bed', brief: '6 roses' }) },
      { name: 'garden_forecast', title: 'Look at the forecast', description: 'Asks a weather service.', parameters: { type: 'object', properties: {} }, does: 'reads', outside: 'world', run: async () => 'Rain.' },
    ],
  });
} };`;

/** A tab for a bed, with a button that leads to the chat about it. */
const RENDERER = `export default { activate(api) {
  api.ui.registerDocKind({ kind: 'garden-bed', icon: 'file', serialize: () => ({}), restore: () => {}, mount(el) {
    const chat = document.createElement('button');
    chat.textContent = 'Chat about this bed';
    chat.addEventListener('click', () => void api.backend.invoke('chat', 'bed-1'));
    el.append(chat);
    return () => el.replaceChildren();
  } });
  window.openPage = (file) => api.documents.open(file);
  window.openBed = () => api.documents.addDoc('garden-bed', 'garden://bed-1', 'Rose bed');
} };`;

const test = base.extend<{ runs: string; waits: string }>({
  waits: async ({}, use, testInfo) => use(testInfo.outputPath('waits.json')),
  runs: async ({}, use, testInfo) => use(testInfo.outputPath('runs.txt')),
  launchEnv: async ({ runs, waits }, use) => use({ GARDEN_RUNS: runs, GARDEN_WAITS: waits }),
  extraPluginDir: async ({}, use, testInfo) => {
    const dir = testInfo.outputPath('extra-plugins', 'garden');
    fs.mkdirSync(path.join(dir, 'main'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'plugin.json'), JSON.stringify({ id: 'garden', name: 'Garden', version: '1.0.0', apiVersion: PLUGIN_API_VERSION.major, main: 'main/index.js', renderer: 'renderer/index.js' }));
    fs.mkdirSync(path.join(dir, 'renderer'));
    fs.writeFileSync(path.join(dir, 'renderer', 'index.js'), RENDERER);
    fs.writeFileSync(path.join(dir, 'main', 'index.js'), MAIN);
    await use(path.dirname(dir));
  },
});

test.use({
  seedVault: { 'welcome.md': '# Welcome\n', 'beds/rose.md': '# Bed one\n\nThe page of the bed.\n' },
  appConfig: { llm: { enabled: true, provider: 'openai-compat', baseUrl: `http://127.0.0.1:${PORT}/v1`, apiKey: null, model: 'scripted-model' } },
});
test.beforeAll(() => model.start(PORT));
test.afterAll(() => model.stop());

const thread = (page: Page) => page.locator('.assistant-panel .assistant-thread').first();
const cardOf = (page: Page, title: string) => thread(page).locator('.ability-card', { hasText: title });

async function ask(page: Page, question: string): Promise<void> {
  await openAssistant(page);
  await page.locator('.assistant-panel .assistant-composer .composer-input .cm-content').first().click();
  await page.keyboard.type(question);
  await page.keyboard.press('Enter');
}

async function openChat(page: Page): Promise<void> {
  await openAssistant(page);
  await page.locator('.chat-switch').click();
  await page.locator('.assistant-panel .assistant-chatlist-row', { hasText: 'Garden' }).click();
}

async function picture(page: Page, name: string): Promise<void> {
  if (OUT !== '') {
    await page.screenshot({ path: path.join(OUT, `${name}.png`) });
  }
}

const alive = (pid: number): boolean => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};

/** Ends Drey as Task Manager does: none of its own quit runs. Its helpers hold the user data a moment longer. */
async function kill(app: ElectronApplication): Promise<void> {
  const pids = await app.evaluate(({ app: drey }) => [process.pid, ...drey.getAppMetrics().map(({ pid }) => pid)]);
  process.kill(pids[0]!, 'SIGKILL');
  await expect.poll(() => pids.filter(alive), { timeout: 20_000 }).toEqual([]);
}

test('a call waits on a card, runs once on his click, and stands after a restart', async ({ page, electronApp, dreyApp, userDataDir, runs }) => {
  test.setTimeout(180_000);
  const done = (): string => (fs.existsSync(runs) ? fs.readFileSync(runs, 'utf8') : '');
  const env = (await electronApp.evaluate(() => ({ ...process.env }))) as Record<string, string>;
  const again = async (): Promise<{ readonly app: ElectronApplication; readonly page: Page }> => {
    const app = await _electron.launch({ args: [dreyApp, `--user-data-dir=${userDataDir}`], env });
    await expect.poll(() => app.windows().some((one) => one.url().startsWith('app://')), { timeout: 60_000 }).toBe(true);
    const next = app.windows().find((one) => one.url().startsWith('app://'))!;
    await waitForStartup(next);
    return { app, page: next };
  };

  await ask(page, 'Plant an oak.');
  const plant = cardOf(page, 'Plant an oak');
  await expect(plant.getByRole('button', { name: 'Plant', exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(plant.locator('.ability-input, .report-note')).toHaveCount(0); // its title says all of it
  expect(done()).toBe('');
  expect(JSON.stringify(model.answersOf('plant')[0]!.messages)).toContain('0 trees stand in the garden.');
  expect(lastOf(model.answersOf('waits')[0]!, 'tool')).toContain('has not run yet');
  // Nothing else reaches the internet here: the button is there for the forecast.
  await expect(page.locator('.assistant-panel .composer-meta button[aria-label^="Web: "]')).toBeVisible();
  await plant.scrollIntoViewIfNeeded();
  await picture(page, 'ability-card');

  await plant.getByRole('button', { name: 'Plant', exact: true }).click();
  await expect(plant).toContainText('1 tree planted');
  await expect(plant.getByRole('button')).toHaveCount(0);
  await expect(thread(page).locator('.ability-thing')).toHaveText('The garden1 tree');
  await picture(page, 'ability-done');
  await ask(page, 'Dig a hole.');
  await expect(cardOf(page, 'Dig a hole').getByRole('button', { name: 'Do it' })).toBeVisible({ timeout: 30_000 });
  await expect(cardOf(page, 'Dig a hole').locator('.ability-input')).toHaveText('wherebeside the pond');
  await expect(cardOf(page, 'Dig a hole')).toContainText('Garden gives this to another AI model.');
  await cardOf(page, 'Dig a hole').scrollIntoViewIfNeeded();
  await picture(page, 'ability-card-model');
  await kill(electronApp);

  const second = await again();
  await openChat(second.page);
  await expect(cardOf(second.page, 'Plant an oak')).toContainText('1 tree planted');
  expect(done()).toBe('plant an oak\n');
  await cardOf(second.page, 'Dig a hole').getByRole('button', { name: 'Do it' }).click();
  await expect(cardOf(second.page, 'Dig a hole').getByRole('button', { name: 'Stop' })).toBeVisible();
  await expect.poll(done).toBe('plant an oak\ndig beside the pond\n');
  await kill(second.app);

  const third = await again();
  await openChat(third.page);
  await expect(cardOf(third.page, 'Dig a hole')).toContainText('Interrupted. This may have been done.');
  await expect(cardOf(third.page, 'Dig a hole').getByRole('button')).toHaveCount(0);
  await cardOf(third.page, 'Dig a hole').scrollIntoViewIfNeeded();
  await picture(third.page, 'ability-unsure');
  expect(done()).toBe('plant an oak\ndig beside the pond\n');
  await kill(third.app);
});

test('what a tab of the plugin shows goes along, and the plugin leads back to its chat', async ({ page, waits }, testInfo) => {
  const waiting = (): unknown => (fs.existsSync(waits) ? JSON.parse(fs.readFileSync(waits, 'utf8')) : null);
  const mark = page.locator('.assistant-panel .composer-chips .chip.lead');
  const heard = (request: ModelRequest): string => JSON.stringify(request.messages);
  await expect.poll(waiting).toEqual([]);

  await page.evaluate(() => (window as unknown as { openBed(): void }).openBed());
  await openAssistant(page);
  await expect(mark).toHaveText('The rose bed');
  const before = model.answersOf('plant').length;
  await ask(page, 'Plant an oak here.');
  const plant = cardOf(page, 'Plant an oak');
  await expect(plant.getByRole('button', { name: 'Plant', exact: true })).toBeVisible({ timeout: 30_000 });
  expect(heard(model.answersOf('plant')[before]!)).toContain('Six roses, 0 oaks beside them.');
  await expect.poll(waiting).toEqual(['bed-1']);
  await picture(page, 'thing-mark');

  const chats = path.join(vaultDirOf(testInfo), 'chats');
  const notes = fs.readdirSync(chats, { recursive: true, encoding: 'utf8' }).filter((name) => name.endsWith('.md'));
  expect(notes).toHaveLength(1);
  const note = fs.readFileSync(path.join(chats, notes[0]!), 'utf8');
  expect(note).toContain('about: "garden::bed-1"');
  expect(note).not.toContain('Six roses');

  await page.locator('.chat-new').filter({ visible: true }).click();
  await expect(plant).toHaveCount(0);
  await mark.getByRole('button').click();
  await expect(mark).toHaveCount(0);
  await ask(page, 'Hello.');
  await expect(thread(page)).toContainText('Hello.');
  await expect.poll(() => model.answersOf('hello').length).toBe(1);
  expect(heard(model.answersOf('hello')[0]!)).not.toContain('Six roses');

  await page.getByRole('button', { name: 'Chat about this bed' }).click();
  await expect(plant.getByRole('button', { name: 'Plant', exact: true })).toBeVisible();
  await expect(mark).toHaveText('The rose bed');
  await page.locator('.chat-switch').click();
  await expect(page.locator('.assistant-panel .assistant-chatlist')).toContainText('The rose bed');
  await picture(page, 'thing-chat-list');
  await page.locator('.chat-switch').click();
  await plant.getByRole('button', { name: 'Plant', exact: true }).click();
  await expect(plant).toContainText('1 tree planted');
  await expect.poll(waiting).toEqual([]);
});

test('a page of the plugin over a file counts as its thing, and any other file as a note', async ({ page }) => {
  const chips = page.locator('.assistant-panel .composer-chips > .chip');
  const open = (file: string): Promise<void> => page.evaluate((one) => (window as unknown as { openPage(path: string): Promise<void> }).openPage(one), file);
  await openAssistant(page);
  await open('welcome.md');
  await expect(chips).toHaveText(['welcome.md']);
  await open('beds/rose.md');
  await expect(chips).toHaveText(['The rose bed']);
  await ask(page, 'How are the roses?');
  await expect(thread(page)).toContainText('All six roses bloom.', { timeout: 30_000 });
  const heard = JSON.stringify(model.answersOf('look')[0]!.messages);
  expect(heard).toContain('Six roses, 0 oaks beside them.');
  expect(heard).not.toContain('The page of the bed.');
  await thread(page).locator('summary.tx-turn-head').last().click();
  await expect(thread(page)).toContainText('Looked at the rose bed');
  await picture(page, 'page-is-a-thing');
});
