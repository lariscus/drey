import type { Locator, Page } from '@playwright/test';
import * as path from 'node:path';
import { openAssistant } from './fixtures/assistant-head';
import { expect, test } from './fixtures/drey';
import { lastOf, ScriptedModel } from './fixtures/scripted-model';
import { workerPort } from './fixtures/worker-port';

/** An answer ends early in the built app, its tool rounds used up or its model failed: it says what it has, and *Continue* goes on. */

const OUT = process.env['DREY_BOARD_OUT'] ?? '';
const PORT = workerPort(27381);
const model = new ScriptedModel([
  { name: 'title', when: { noTools: true }, reply: { content: 'Harbours' } },
  { name: 'closing', when: { user: /tool budget for this question is used up/ }, reply: { content: 'I read one of the two harbours. The fee of the second is still open.' } },
  { name: 'broken', when: { user: /Note the fee/, afterTool: 'vault_write' }, times: 1, reply: { fails: 'the model is overloaded' } },
  { name: 'mended', when: { user: /GO ON:/, system: /./, test: (request) => JSON.stringify(request.messages).includes('Note the fee') }, reply: { content: 'The fee stands in the new note.' } },
  { name: 'note', when: { user: /Note the fee/, offers: 'vault_write' }, reply: { toolCalls: [{ name: 'vault_write', args: { path: 'fee.md', content: 'The fee is 12 euros.', mode: 'create' } }] } },
  { name: 'done', when: { user: /GO ON:/, afterTool: 'vault_read' }, reply: { content: 'Both read: 12 and 20 euros.' } },
  { name: 'go-on', when: { user: /GO ON:/ }, reply: { toolCalls: [{ name: 'vault_read', args: { path: 'south.md' } }] } },
  { name: 'read', when: { offers: 'vault_read' }, reply: { toolCalls: [{ name: 'vault_read', args: { path: 'north.md' } }] } },
]);

test.use({
  seedVault: { 'north.md': 'The fee is 12 euros.\n', 'south.md': 'The fee is 20 euros.\n' },
  appConfig: {
    llm: { enabled: true, provider: 'openai-compat', baseUrl: `http://127.0.0.1:${PORT}/v1`, apiKey: null, model: 'scripted-model' },
    tools: { maxRounds: 1, vault: { write: 'auto' } },
  },
});
test.beforeAll(() => model.start(PORT));
test.afterAll(() => model.stop());

async function ask(page: Page, question: string): Promise<Locator> {
  await openAssistant(page);
  const panel = page.locator('.assistant-panel').first();
  await panel.locator('.assistant-composer .composer-input .cm-content').click();
  await page.keyboard.type(question);
  await page.keyboard.press('Enter');
  return panel.locator('.assistant-thread');
}

test('Continue goes on from an answer that ran out of tool rounds', async ({ page }) => {
  const thread = await ask(page, 'Compare the fees of the harbours.');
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

test('a model that fails after it wrote a note leaves the question, what it did and the error', async ({ page }) => {
  const thread = await ask(page, 'Note the fee of the north harbour.');
  const row = thread.locator('.go-on');
  await expect(row).toContainText('The answer broke off:', { timeout: 30_000 });
  await expect(row).toContainText('the model is overloaded');
  await expect(thread).toContainText('Note the fee of the north harbour.');
  await thread.locator('summary.tx-turn-head').last().click();
  await expect(thread.locator('.tx-step').last()).toContainText('fee.md');
  await expect(page.locator('app-dock[side="left"] .node.file', { hasText: 'fee.md' })).toBeVisible();
  if (OUT !== '') {
    await row.scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(OUT, 'broke-off.png') });
  }
  await row.getByRole('button', { name: 'Continue' }).click();
  await expect(thread).toContainText('The fee stands in the new note.', { timeout: 30_000 });
  await expect(row).toHaveCount(0);
});
