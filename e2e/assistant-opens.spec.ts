import path from 'node:path';
import type { Page } from '@playwright/test';
import { showDockPanel } from './fixtures/dock-panel';
import { expect, reloadApp, test } from './fixtures/drey';
import { lastOf, ScriptedModel } from './fixtures/scripted-model';
import { tabSelector } from './fixtures/tabs';
import { workerPort } from './fixtures/worker-port';

/**
 * ADR-0224 in the built app: he asks Pia to show him something, and it stands open at once, with a grey line under her
 * answer and no card. What he had not saved stays, and the chat opened again brings nothing up a second time.
 */
const PORT = workerPort(27541);
const OUT = process.env['DREY_BOARD_OUT'] ?? '';
const model = new ScriptedModel([
  { name: 'title', when: { noTools: true }, reply: { content: 'Harbour' } },
  { name: 'none', when: { toolResult: /^Error: / }, reply: { content: 'There is no note of that name.' } },
  { name: 'open', when: { toolResult: /^Opened / }, reply: { content: 'Here it is.' } },
  { name: 'concept', when: { user: /Open the concept/ }, reply: { toolCalls: [{ name: 'open', args: { kind: 'file', name: 'harbour', heading: 'Costs' } }] } },
  { name: 'settings', when: { user: /settings for models/ }, reply: { toolCalls: [{ name: 'open', args: { kind: 'settings', name: 'AI model' } }] } },
  { name: 'missing', when: { user: /Open the budget/ }, reply: { toolCalls: [{ name: 'open', args: { kind: 'file', name: 'budget.md' } }] } },
]);

test.beforeAll(() => model.start(PORT));
test.afterAll(() => model.stop());
test.use({
  seedVault: { 'welcome.md': '# Welcome\n', 'concepts/harbour.md': `# Harbour\n\n${'A line about the quay.\n\n'.repeat(60)}## Costs\n\nThree cranes.\n` },
  appConfig: { spellcheck: { enabled: false }, llm: { enabled: true, provider: 'openai-compat', baseUrl: `http://127.0.0.1:${PORT}/v1`, apiKey: null, model: 'scripted-model' } },
});

const panel = (page: Page) => page.locator('.assistant-panel');
const lines = (page: Page) => panel(page).locator('.assistant-thread').getByText(/^Opened /);
const tab = (page: Page, name: string) => page.locator(tabSelector(), { hasText: name });

async function ask(page: Page, words: string, answer: string, times: number): Promise<void> {
  await panel(page).locator('.composer-input .cm-content').click();
  await page.keyboard.type(words);
  await page.keyboard.press('Enter');
  await expect(panel(page).locator('.tx-reply', { hasText: answer })).toHaveCount(times, { timeout: 60_000 });
}

test('what he asks to see opens at once, and only once', async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1500, height: 900 });
  await page.getByText('welcome.md').first().click();
  await page.locator('.cm-content', { hasText: 'Welcome' }).first().click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type('Not saved yet.');
  await showDockPanel(page, 'assistant', 'Pia');

  await ask(page, 'Open the concept at its costs', 'Here it is.', 1);
  await expect(page.locator('.cm-line', { hasText: 'Three cranes.' })).toBeInViewport();
  await expect(tab(page, 'harbour.md')).toHaveCount(1);
  await expect(lines(page)).toHaveText(['Opened harbour.md']);
  await expect(panel(page).locator('.target-card')).toHaveCount(0);
  if (OUT !== '') {
    await page.screenshot({ path: path.join(OUT, 'pia-opens-note.png') });
  }

  await ask(page, 'Open the settings for models', 'Here it is.', 2);
  await expect(page.locator('app-settings')).toContainText('AI model');
  await expect(lines(page)).toHaveText(['Opened harbour.md', 'Opened Settings: AI model']);
  if (OUT !== '') {
    await page.screenshot({ path: path.join(OUT, 'pia-opens-settings.png') });
  }

  await ask(page, 'Open the budget', 'There is no note of that name.', 1);
  await expect(lines(page)).toHaveCount(2);
  expect(lastOf(model.answersOf('none')[0]!, 'tool')).toContain('there is no file "budget.md"');

  await tab(page, 'Settings').locator('.close').click();
  await expect(tab(page, 'Settings')).toHaveCount(0);
  await tab(page, 'welcome.md').click();
  await expect(page.locator('.cm-line', { hasText: 'Not saved yet.' })).toBeVisible();
  await reloadApp(page);
  await showDockPanel(page, 'assistant', 'Pia');
  await expect(lines(page)).toHaveCount(2);
  await expect(tab(page, 'Settings')).toHaveCount(0);
});
