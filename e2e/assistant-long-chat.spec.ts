import { readdirSync, readFileSync } from 'node:fs';
import * as path from 'node:path';
import { openAssistant } from './fixtures/assistant-head';
import { expect, test, vaultDirOf } from './fixtures/drey';
import { ScriptedModel, type ModelRequest } from './fixtures/scripted-model';
import { workerPort } from './fixtures/worker-port';

/** A long chat in the built app, in a window that is known (req-608): old reads go to the model as a line, the words stay, and the chat's note keeps all. */

const PORT = workerPort(27391);
const NOTES = Array.from({ length: 12 }, (_, at) => `berth-${at}.md`);
const model = new ScriptedModel([
  { name: 'title', when: { noTools: true }, reply: { content: 'Berths' } },
  { name: 'answer', when: { afterTool: 'vault_read' }, reply: { content: 'All berths are read.' } },
  { name: 'read', when: { offers: 'vault_read' }, reply: { toolCalls: NOTES.map((name) => ({ name: 'vault_read', args: { path: name } })) } },
]);

test.use({
  seedVault: Object.fromEntries(NOTES.map((name) => [name, `Text of ${name}. ${'The berth is free. '.repeat(100)}\n`])),
  appConfig: {
    llm: { enabled: true, provider: 'openai-compat', baseUrl: `http://127.0.0.1:${PORT}/v1`, apiKey: null, model: 'scripted-model', contextWindows: { 'scripted-model': 32_768 } },
  },
});
test.beforeAll(() => model.start(PORT));
test.afterAll(() => model.stop());

const results = (request: ModelRequest): readonly string[] => request.messages.filter(({ role }) => role === 'tool').map(({ content }) => String(content));

test('old reads give way in what is sent, and nowhere else', async ({ page }, testInfo) => {
  await openAssistant(page);
  const panel = page.locator('.assistant-panel').first();
  for (let n = 1; n <= 4; n++) {
    await panel.locator('.assistant-composer .composer-input .cm-content').click();
    await page.keyboard.type(`Which berths are free on day ${n}?`);
    await page.keyboard.press('Enter');
    await expect.poll(() => model.answersOf('answer').length, { timeout: 30_000 }).toBe(n);
    await expect(panel.locator('.assistant-thread').getByText('All berths are read.')).toHaveCount(n);
  }
  const ring = panel.locator('.context-ring');
  await expect(ring).toHaveAttribute('title', /^Context \d+%/);
  await ring.click();
  await expect(page.locator('body > .usage-record')).toContainText('of 16,384 tokens');
  await page.keyboard.press('Escape');
  const last = model.answersOf('read').at(-1)!;
  expect(results(last)).toHaveLength(36);
  expect(results(last)[0]).toBe('[Left out to save room: what vault_read {"path":"berth-0.md"} answered. Call it again if you need it.]');
  expect(results(last).at(-1)).toContain('Text of berth-11.md');
  for (let n = 1; n <= 4; n++) {
    expect(JSON.stringify(last.messages)).toContain(`free on day ${n}?`);
  }
  const chats = path.join(vaultDirOf(testInfo), 'chats');
  const files = readdirSync(chats, { recursive: true, encoding: 'utf8' }).filter((name) => name.endsWith('.md'));
  expect(files).toHaveLength(1);
  const note = readFileSync(path.join(chats, files[0]!), 'utf8');
  expect(note).not.toContain('Left out to save room');
  expect(note.split('Text of berth-0.md').length - 1).toBe(4);
});
