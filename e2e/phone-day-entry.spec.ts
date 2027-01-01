import type { Page } from '@playwright/test';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { OwnerChatClick, OwnerChatClicked, OwnerChatMessage, OwnerChatSent, OwnerChatView } from '../shared/plugin-api';
import { PLUGIN_API_VERSION } from '../shared/plugin-api/versions';
import { dailyPathFor } from '../shared/daily';
import { formatDate } from '../shared/timestamp';
import { openAssistant } from './fixtures/assistant-head';
import { expect, test as base } from './fixtures/drey';
import { ScriptedModel } from './fixtures/scripted-model';
import { tabSelector } from './fixtures/tabs';
import { workerPort } from './fixtures/worker-port';

/**
 * ADR-0234: what he says on his phone stands at the end of today's daily note, in the built app. The phone's part is played
 * by a plugin that hands his messages and clicks over as Crew's page does (`ctx.chats`).
 */
const OUT = process.env['DREY_BOARD_OUT'] ?? '';
const PORT = workerPort(27931);
const NOTE = dailyPathFor(formatDate(new Date()), 'daily');
const BEFORE = 'The spare key lies under the blue pot.';
const model = new ScriptedModel([
  { name: 'title', when: { noTools: true }, reply: { content: 'The licence' } },
  { name: 'written', when: { toolResult: /^Written/ }, reply: { content: 'It is in your daily note.' } },
  { name: 'waits', when: { toolResult: /not in the note yet/ }, reply: { content: 'The opening hours wait below for your click.' } },
  { name: 'task', when: { user: /by Friday/, offers: 'day_entry' }, reply: { toolCalls: [{ name: 'day_entry', args: { text: 'clear up the licence question', task: true, due: '2027-01-08' } }] } },
  { name: 'others', when: { user: /museum/, offers: 'day_entry' }, reply: { toolCalls: [{ name: 'day_entry', args: { text: 'Museum open 10:00 to 17:00, closed on Mondays' } }] } },
]);

const MAIN = `module.exports = { activate(ctx) {
  ctx.ipc.handle('send', (message) => ctx.chats.send(message));
  ctx.ipc.handle('read', (chat) => ctx.chats.read(chat));
  ctx.ipc.handle('click', (click) => ctx.chats.click(click));
} };`;
const RENDERER = `export default { activate(api) { window.phone = (channel, payload) => api.backend.invoke(channel, payload); } };`;

const test = base.extend({
  launchEnv: async ({}, use) => use({}),
  // `tools` stands there: settings without it and without profiles are of an older Drey, whose notes right may be off.
  appConfig: async ({}, use) => use({ tools: {}, appearance: { theme: 'light' }, daily: { openOnStartup: true }, llm: { enabled: true, provider: 'openai-compat', baseUrl: `http://127.0.0.1:${PORT}/v1`, apiKey: null, model: 'scripted-model' } }),
  seedVault: async ({}, use) => use({ [NOTE]: `# ${formatDate(new Date())}\n\n## 08:10\n${BEFORE}\n` }),
  extraPluginDir: async ({}, use, testInfo) => {
    const dir = testInfo.outputPath('extra-plugins', 'phone');
    for (const [name, text] of [['main', MAIN], ['renderer', RENDERER]] as const) {
      fs.mkdirSync(path.join(dir, name), { recursive: true });
      fs.writeFileSync(path.join(dir, name, 'index.js'), text);
    }
    fs.writeFileSync(path.join(dir, 'plugin.json'), JSON.stringify({ id: 'phone', name: 'Phone', version: '1.0.0', apiVersion: PLUGIN_API_VERSION.major, main: 'main/index.js', renderer: 'renderer/index.js' }));
    await use(path.dirname(dir));
  },
});
test.beforeAll(() => model.start(PORT));
test.afterAll(() => model.stop());

async function onPhone<T>(page: Page, channel: 'send' | 'read' | 'click', payload: OwnerChatMessage | OwnerChatClick | string): Promise<T> {
  return page.evaluate(([name, what]) => (window as unknown as { phone(channel: string, payload: unknown): Promise<unknown> }).phone(name, what), [channel, payload] as const) as Promise<T>;
}

test('an entry from the phone joins the daily note, beside unsaved text too, and the model reads nothing of it', async ({ page, vaultDir }) => {
  const file = path.join(vaultDir, NOTE);
  const read = (): string => fs.readFileSync(file, 'utf8');
  const editor = page.locator('app-editor .cm-content').first();
  await expect(editor).toContainText(BEFORE);

  const sent = await onPhone<OwnerChatSent>(page, 'send', { key: 'k1', chat: null, text: 'Note: clear up the licence question, by Friday' });
  expect(sent).toMatchObject({ kind: 'answered' });
  const chat = (sent as { chat: string }).chat;
  const LINE = '- [ ] clear up the licence question 📅 2027-01-08';
  expect(read()).toMatch(new RegExp(`## 08:10\\n${BEFORE}\\n\\n## \\d\\d:\\d\\d\\n${LINE.replace(/[[\]]/g, '\\$&')}\\n$`));
  expect((await onPhone<OwnerChatView>(page, 'read', chat)).turns.at(-1)).toMatchObject({ text: 'It is in your daily note.', rows: [{ kind: 'step', title: 'Daily note: clear up the licence question', brief: 'due 2027-01-08' }], cards: [] });
  await expect(editor).toContainText('clear up the licence question');

  // He types at the desk and has not saved: words that are not his wait, and his click on the phone joins them.
  await editor.click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type('typed and not saved');
  await expect(page.locator(tabSelector(' .dirty'))).toHaveCount(1);
  const saved = read();
  await onPhone(page, 'send', { key: 'k2', chat, text: 'And note when the museum is open' });
  const card = (await onPhone<OwnerChatView>(page, 'read', chat)).turns.at(-1)!.cards[0]!;
  expect(card).toMatchObject({ title: "Add to today's daily note", text: 'Museum open 10:00 to 17:00, closed on Mondays', button: 'Add', state: 'open', press: true });
  await expect(editor).not.toContainText('Museum open');
  expect(await onPhone<OwnerChatClicked>(page, 'click', { chat, card: card.id, seen: card.seen, does: 'press' })).toEqual({ kind: 'settled' });
  await expect(editor).toContainText('typed and not saved');
  await expect(editor).toContainText('Museum open 10:00 to 17:00, closed on Mondays');
  expect(read()).toBe(saved);

  expect(JSON.stringify(model.requests)).not.toContain(BEFORE);
  if (OUT !== '') {
    await openAssistant(page);
    await page.locator('.chat-switch').click();
    await page.locator('.assistant-panel .assistant-chatlist-row').first().click();
    await expect(page.locator('.assistant-panel .assistant-thread').first()).toContainText('It is in your daily note.');
    await page.screenshot({ path: path.join(OUT, 'daily-note-and-chat.png') });
  }
});
