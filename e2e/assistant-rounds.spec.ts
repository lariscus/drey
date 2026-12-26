import * as path from 'node:path';
import { openAssistant } from './fixtures/assistant-head';
import { expect, test } from './fixtures/drey';
import { lastOf, ScriptedModel } from './fixtures/scripted-model';
import { workerPort } from './fixtures/worker-port';

/** The tool rounds of a question run out in the built app: the answer says what it has, and *Continue* goes on. */

const OUT = process.env['DREY_BOARD_OUT'] ?? '';
const PORT = workerPort(27381);
const model = new ScriptedModel([
  { name: 'title', when: { noTools: true }, reply: { content: 'Harbours' } },
  { name: 'closing', when: { user: /tool budget for this question is used up/ }, reply: { content: 'I read one of the two harbours. The fee of the second is still open.' } },
  { name: 'done', when: { user: /GO ON:/, afterTool: 'vault_read' }, reply: { content: 'Both read: 12 and 20 euros.' } },
  { name: 'go-on', when: { user: /GO ON:/ }, reply: { toolCalls: [{ name: 'vault_read', args: { path: 'south.md' } }] } },
  { name: 'read', when: { offers: 'vault_read' }, reply: { toolCalls: [{ name: 'vault_read', args: { path: 'north.md' } }] } },
]);

test.use({
  seedVault: { 'north.md': 'The fee is 12 euros.\n', 'south.md': 'The fee is 20 euros.\n' },
  appConfig: {
    llm: { enabled: true, provider: 'openai-compat', baseUrl: `http://127.0.0.1:${PORT}/v1`, apiKey: null, model: 'scripted-model' },
    tools: { maxRounds: 1 },
  },
});
test.beforeAll(() => model.start(PORT));
test.afterAll(() => model.stop());

test('Continue goes on from an answer that ran out of tool rounds', async ({ page }) => {
  await openAssistant(page);
  const panel = page.locator('.assistant-panel').first();
  await panel.locator('.assistant-composer .composer-input .cm-content').click();
  await page.keyboard.type('Compare the fees of the harbours.');
  await page.keyboard.press('Enter');
  const thread = panel.locator('.assistant-thread');
  await expect(thread).toContainText('is still open', { timeout: 30_000 });
  const row = thread.locator('.go-on');
  await expect(row).toContainText('The tool rounds are used up.');
  if (OUT !== '') {
    await page.screenshot({ path: path.join(OUT, 'continue.png') });
  }
  await row.getByRole('button', { name: 'Continue' }).click();
  await expect(thread).toContainText('Both read: 12 and 20 euros.', { timeout: 30_000 });
  expect(lastOf(model.answersOf('done')[0]!, 'tool')).toContain('The fee is 20 euros.');
  await expect(row).toHaveCount(0);
});
