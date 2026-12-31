import type { Locator, Page } from '@playwright/test';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { openAssistant } from './fixtures/assistant-head';
import { expect, reloadApp, test as base, vaultDirOf } from './fixtures/drey';
import { arrangeDocks, sizeWindow } from './fixtures/fidelity-desk';
import { ScriptedModel } from './fixtures/scripted-model';
import { workerPort } from './fixtures/worker-port';
import { PLUGIN_API_VERSION } from '../shared/plugin-api/versions';

/**
 * The Assistant speaks by itself of what a plugin lists as waiting, broken or the answer he asked for (ADR-0214), in the
 * built app: in the chat he asked in, of the thing or of the day, without the model, not while he writes, and it lights the closed panel.
 */
const OUT = process.env['DREY_BOARD_OUT'] ?? '';
const PORT = workerPort(27611);
const model = new ScriptedModel([
  { name: 'title of the ovens', when: { noTools: true, user: /ovens/ }, reply: { content: 'Hot ovens' } },
  { name: 'title', when: { noTools: true }, reply: { content: 'The dough' } },
  { name: 'dough', when: { user: /dough/ }, reply: { content: 'Three: Margherita, Calzone and Garlic bread. All three now link to Basics.' } },
  { name: 'title of the search', when: { noTools: true, user: /slower/ }, reply: { content: 'The slow search' } },
  { name: 'ordered', when: { toolResult: /An agent looks/ }, reply: { content: 'An agent is looking into it.' } },
  { name: 'order', when: { user: /slower/, offers: 'orders_ask' }, reply: { toolCalls: [{ name: 'orders_ask', args: {} }] } },
  { name: 'ovens', when: { user: /ovens/ }, reply: { content: 'Two of them reach 300 degrees.' } },
]);

/** What waits stands in the file `ORDERS`; without the file nothing is known yet. */
const MAIN = `
const fs = require('node:fs');
const file = process.env.ORDERS;
const read = () => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null);
module.exports = { activate(ctx) {
  let changed = () => {};
  ctx.ipc.handle('changed', () => changed());
  ctx.ipc.handle('chat', (id, windowId) => ctx.abilities.openChat('orders', id, windowId));
  ctx.ipc.handle('day', (_, windowId) => ctx.abilities.openDay(windowId));
  ctx.abilities.register({
    id: 'orders', name: 'Orders',
    tools: [{ name: 'orders_ask', title: 'Have it checked', description: 'Has an agent look into something.', parameters: { type: 'object', properties: {} }, does: 'prepares', first: true, run: async () => ({ text: 'An agent looks into it.', files: [], shows: ['3'], reports: ['3'] }) }],
    onChange: (tell) => { changed = tell; return () => {}; },
    things: {
      read: async (id) => { const one = (read() || []).find((order) => order.id === id); return one ? { title: one.title, state: one.state } : null; },
      news: async () => { const all = read(); return all && all.filter((order) => order.why).map(({ id, why, key, text }) => ({ id, why, key, text })); },
    },
  });
} };`;
const RENDERER = `export default { activate(api) {
  window.ordersChanged = () => api.backend.invoke('changed');
  window.openDay = () => api.backend.invoke('day');
  window.openOrderChat = (id) => api.backend.invoke('chat', id);
} };`;

const LIST = { id: '1', title: 'Sort the list by shelf', state: 'Accept the plan', why: 'waits', key: 'plan-1', text: 'The plan is ready. It has two parts and five points for you to confirm.' };
const OVEN = { id: '2', title: 'Compare the ovens', state: 'Stopped', why: 'broken', key: 'stop-1', text: 'The work stopped: the page with the prices cannot be reached.' };

const RAW = 'Read [the prices](https://a.example) ![now](https://a.example/p.png)';

const test = base.extend<{ orders: string; theme: 'dark' | 'light' }>({
  theme: ['dark', { option: true }],
  orders: async ({}, use, testInfo) => use(testInfo.outputPath('orders.json')),
  launchEnv: async ({ orders }, use) => use({ ORDERS: orders }),
  appConfig: async ({ theme }, use) => use({ appearance: { theme }, llm: { enabled: true, provider: 'openai-compat', baseUrl: `http://127.0.0.1:${PORT}/v1`, apiKey: null, model: 'scripted-model' } }),
  extraPluginDir: async ({}, use, testInfo) => {
    const dir = testInfo.outputPath('extra-plugins', 'orders');
    for (const [name, text] of [['main', MAIN], ['renderer', RENDERER]] as const) {
      fs.mkdirSync(path.join(dir, name), { recursive: true });
      fs.writeFileSync(path.join(dir, name, 'index.js'), text);
    }
    fs.writeFileSync(path.join(dir, 'plugin.json'), JSON.stringify({ id: 'orders', name: 'Orders', version: '1.0.0', apiVersion: PLUGIN_API_VERSION.major, main: 'main/index.js', renderer: 'renderer/index.js' }));
    await use(path.dirname(dir));
  },
});

test.use({ seedVault: { 'welcome.md': '# Welcome\n' } });
test.beforeAll(() => model.start(PORT));
test.afterAll(() => model.stop());

const thread = (page: Page): Locator => page.locator('.assistant-panel .assistant-thread').first();
const field = (page: Page): Locator => page.locator('.assistant-panel .assistant-composer .composer-input .cm-content').first();
const row = (page: Page, title: string): Locator => thread(page).locator('.ability-thing', { hasText: title });

async function ask(page: Page, question: string): Promise<void> {
  await openAssistant(page);
  await field(page).click();
  await page.keyboard.type(question);
  await page.keyboard.press('Enter');
}

for (const theme of ['dark', 'light'] as const) {
  test.describe(theme, () => {
    test.use({ theme });

    test(`what waits is said where it belongs, once and without the model (${theme})`, async ({ page, electronApp, orders }, testInfo) => {
      test.setTimeout(120_000);
      const tell = async (list: readonly unknown[]): Promise<void> => {
        fs.writeFileSync(orders, JSON.stringify(list));
        await page.evaluate(() => (window as unknown as { ordersChanged(): Promise<void> }).ordersChanged());
      };
      const picture = async (name: string): Promise<void> => {
        if (OUT !== '') {
          await page.screenshot({ path: path.join(OUT, `${name}-${theme}.png`) });
        }
      };
      await sizeWindow(electronApp);
      await arrangeDocks(page, { left: ['Files'], shown: ['Files'], collapsed: [], flexes: {} });
      await reloadApp(page);
      await ask(page, 'Which recipes use this dough?');
      await expect(thread(page)).toContainText('Garlic bread');
      const calls = model.requests.length;

      // He writes: the words come once he paused.
      await page.keyboard.type('And how long');
      await tell([LIST]);
      await page.waitForTimeout(4_000);
      await expect(row(page, LIST.title)).toHaveCount(0);
      await expect(row(page, LIST.title)).toHaveText(`${LIST.title}${LIST.state}`, { timeout: 20_000 });
      await expect(thread(page).getByText(LIST.text)).toBeInViewport({ ratio: 1 });
      await expect(field(page)).toHaveText('And how long');
      await picture('one-message');

      // The other thing has a chat of its own; the closed panel lights up.
      await page.keyboard.press('Control+a');
      await page.keyboard.press('Delete');
      fs.writeFileSync(orders, JSON.stringify([LIST, { ...OVEN, why: undefined }]));
      await page.evaluate(() => (window as unknown as { openOrderChat(id: string): Promise<void> }).openOrderChat('2'));
      await expect(page.locator('.assistant-panel .composer-chips .chip.lead')).toHaveText(OVEN.title);
      await ask(page, 'Which ovens are hot enough?');
      await expect(thread(page)).toContainText('300 degrees');
      await page.locator('.chat-switch').click();
      await page.locator('.assistant-panel .assistant-chatlist-row', { hasText: /dough/ }).click();
      await expect(thread(page)).toContainText('Garlic bread');
      await tell([LIST, OVEN]);
      await expect.poll(() => notesOf(vaultDirOf(testInfo)).filter((note) => note.includes(OVEN.text)).length, { timeout: 20_000 }).toBe(1);
      await expect(thread(page)).not.toContainText(OVEN.text);
      await page.locator('.chat-switch').click();
      const unread = page.locator('.assistant-panel .assistant-chatlist-row', { hasText: OVEN.title });
      await expect(unread.locator('.relay-chip')).toHaveText('1 open');
      await picture('unread-in-the-list');
      await unread.click();
      await expect(row(page, OVEN.title)).toBeVisible();
      await expect(thread(page)).toContainText(OVEN.text);
      await picture('in-the-chat-of-the-thing');

      // Its thing is gone: the chat stays and says so.
      await tell([LIST]);
      await expect(page.locator('.assistant-panel')).toContainText('What this chat was about cannot be found now.');
      await expect(thread(page)).toContainText('300 degrees');
      await picture('thing-gone');

      // Its words are no Markdown, and a Retry above them does not take them away for good.
      await tell([LIST, { ...OVEN, key: 'stop-2', text: RAW }]);
      await expect(thread(page)).toContainText(RAW, { timeout: 20_000 });
      await expect(thread(page).locator('a, img')).toHaveCount(0);
      const answer = thread(page).locator('.tx-answer', { hasText: '300 degrees' });
      await answer.hover();
      await answer.getByRole('button', { name: 'Retry' }).click();
      await expect(thread(page)).not.toContainText(RAW);
      await expect(thread(page)).toContainText(RAW, { timeout: 20_000 });
      await expect(thread(page)).not.toContainText(OVEN.text);

      const notes = notesOf(vaultDirOf(testInfo));
      expect(notes).toHaveLength(2);
      expect(notes.filter((note) => note.includes(LIST.text))).toHaveLength(1);
      // The two questions and nothing for what she said.
      expect(model.requests.slice(calls).filter((request) => JSON.stringify(request.messages.at(-1)).includes(OVEN.text))).toEqual([]);
    });
  });
}

test('the answer he asked for comes back into the chat he asked in, and the chat of the day opens from outside', async ({ page, orders }, testInfo) => {
  const SEARCH = { id: '3', title: 'Why the search got slower', state: 'Done', why: 'done', key: 'answer', text: 'The index is read anew for each word.' };
  const call = (name: 'ordersChanged' | 'openDay' | 'openOrderChat', id?: string): Promise<void> => page.evaluate(([fn, arg]) => (window as unknown as Record<string, (id?: string) => Promise<void>>)[fn!]!(arg), [name, id] as const);
  fs.writeFileSync(orders, JSON.stringify([{ ...SEARCH, state: 'With an agent', why: undefined }, { ...LIST, why: undefined }]));
  await ask(page, 'Have someone check why the search got slower.');
  await expect(thread(page)).toContainText('An agent is looking into it.');
  await expect(page.locator('.assistant-panel button.send')).not.toHaveClass(/\bstop\b/); // while she answers, no other chat opens
  await call('openOrderChat', '1');
  await expect(page.locator('.assistant-panel .composer-chips .chip.lead')).toHaveText(LIST.title);
  // Something else he finished is no news.
  fs.writeFileSync(orders, JSON.stringify([SEARCH, { ...LIST, why: 'done' }]));
  await call('ordersChanged');
  await expect.poll(() => notesOf(vaultDirOf(testInfo)).filter((note) => note.includes(SEARCH.text)).length, { timeout: 20_000 }).toBe(1);
  await call('openDay');
  await expect(thread(page)).toContainText('An agent is looking into it.');
  await expect(thread(page)).toContainText(SEARCH.text);
  expect(notesOf(vaultDirOf(testInfo)).filter((note) => note.includes(LIST.text))).toEqual([]);
});

function notesOf(vault: string): readonly string[] {
  const chats = path.join(vault, 'chats');
  return fs.readdirSync(chats, { recursive: true, encoding: 'utf8' }).filter((name) => name.endsWith('.md')).map((name) => fs.readFileSync(path.join(chats, name), 'utf8'));
}
