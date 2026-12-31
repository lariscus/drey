import { test, expect } from './fixtures/drey';
import { openAssistant } from './fixtures/assistant-head';
import { ScriptedModel, lastOf, type ModelRequest } from './fixtures/scripted-model';
import { viewSwitcher } from './fixtures/view-switcher';
import { workerPort } from './fixtures/worker-port';

/**
 * req-746 in the running app: the Assistant reads the guide of the views and proposes one with
 * `propose_view`. The scripted model plays her: a proposal that names a panel that does not exist comes back as
 * one sentence she relays and no card; one with a side dock under its least comes back clamped, on a card;
 * *Keep as view* makes it a view in the title bar's tabs and opens it; *Discard* on a second card makes
 * nothing. The fixture gives the app its own home; no real model is called.
 */
const PORT = workerPort(41976);

const lastIsUser = (request: ModelRequest): boolean => request.messages.at(-1)?.role === 'user';

const model = new ScriptedModel([
  // The tool comes once she has read its guide, and is there from then on.
  { name: 'guide', when: { offers: 'guide_read', user: /broken view/i, test: (request) => lastIsUser(request) && !request.tools.includes('propose_view') }, reply: { toolCalls: [{ name: 'guide_read', args: { id: 'views' } }] } },
  {
    name: 'broken',
    when: { offers: 'propose_view', user: /broken view/i, afterTool: 'guide_read' },
    reply: { toolCalls: [{ name: 'propose_view', args: { label: 'Broken', layout: { left: { size: 320, panels: ['gallery'] } } } }] },
  },
  {
    name: 'review',
    when: { offers: 'propose_view', user: /review view/i, test: lastIsUser },
    reply: {
      toolCalls: [
        {
          name: 'propose_view',
          args: { label: 'Review week', sentence: 'The files left, me right.', layout: { left: { size: 90, panels: ['files'] }, right: { size: 360, panels: ['assistant'] } } },
        },
      ],
    },
  },
  {
    name: 'second',
    when: { offers: 'propose_view', user: /second view/i, test: lastIsUser },
    reply: { toolCalls: [{ name: 'propose_view', args: { label: 'Second', layout: { left: { size: 320, panels: ['files'] } } } }] },
  },
  { name: 'after', when: { afterTool: 'propose_view' }, reply: (request) => ({ content: lastOf(request, 'tool').startsWith('Error:') ? lastOf(request, 'tool') : 'Here is one.' }) },
  { name: 'title', when: { noTools: true }, reply: { content: 'Views' } },
]);

test.beforeAll(async () => {
  await model.start(PORT);
});
test.afterAll(async () => {
  await model.stop();
});

test.use({
  seedVault: { 'Garden/Garden plan 2027.md': '# Garden plan 2027\n\nThe beds on the south side get the most light.\n' },
  appConfig: {
    llm: { enabled: true, provider: 'openai-compat', baseUrl: `http://127.0.0.1:${PORT}/v1`, apiKey: null, model: 'scripted-model' },
  },
});

test('req-746: the Assistant proposes a view on a card; a refusal is one sentence, Keep makes and opens the view, Discard makes nothing', async ({ page }) => {
  await openAssistant(page);
  const panel = page.locator('app-panel-frame', { has: page.locator('.assistant-panel') });
  const thread = panel.locator('.assistant-thread').first();
  const ask = async (question: string): Promise<void> => {
    await panel.locator('.assistant-composer .composer-input .cm-content').click();
    await page.keyboard.type(question);
    await page.keyboard.press('Enter');
  };

  // A panel that does not exist: one sentence, relayed, and no card.
  await ask('A broken view please');
  await expect(thread).toContainText('There is no panel "gallery"', { timeout: 30_000 });
  await expect(thread.locator('.view-card')).toHaveCount(0);
  const offered = model.answersOf('broken').at(-1);
  expect(offered?.tools).toContain('propose_view');
  expect(model.answersOf('guide')).toHaveLength(1);

  // A side dock under its least: clamped, and the card shows the clamped number.
  await ask('A review view please');
  const card = thread.locator('.view-card').last();
  await expect(card).toBeVisible({ timeout: 30_000 });
  await expect(card.locator('.view-card-title')).toHaveText('Review week');
  await expect(card.locator('.view-card-who')).toHaveText('Proposed view');
  await expect(card.locator('.view-card-region > b')).toHaveText(['180', '360']);
  await expect(card.locator('.view-card-note')).toHaveText('The files left, me right.');
  await page.screenshot({ path: test.info().outputPath('req-746-card.png') });

  // Keep as view: one of the saved views in the title bar's tabs, opened at once.
  await card.getByRole('button', { name: 'Keep as view' }).click();
  const switcher = viewSwitcher(page);
  await switcher.expectCurrent('Review week');
  await expect(card.locator('.view-card-actions')).toHaveCount(0);

  // Discard on a second card: nothing is made, and the card goes.
  await ask('A second view please');
  const second = thread.locator('.view-card').filter({ hasText: 'Second' });
  await expect(second).toBeVisible({ timeout: 30_000 });
  await second.getByRole('button', { name: 'Discard' }).click();
  await expect(second).toHaveCount(0);
  await switcher.expectCurrent('Review week');
  await switcher.open();
  await expect(switcher.item('Second')).toHaveCount(0);
  await switcher.close();
});
