/** Handbook: a chat, the chat history, and a change the Assistant proposes beside the text. */
import { ask, assistantPanel, newChat } from './chat';
import { LLM, PORT, QUESTION, REQUEST, exampleModel } from './model';
import { around, expect, makeWorkspaces, openNote, panel, parkMouse, shoot, test } from './stage';

const model = exampleModel();

test.beforeAll(async () => {
  await model.start(PORT);
});
test.afterAll(async () => {
  await model.stop();
});

test.use({ appConfig: { spellcheck: { enabled: false }, llm: LLM } });

test('handbook: chat, chat history, a proposed change', async ({ page }) => {
  await makeWorkspaces(page);
  await openNote(page, 'Spring launch');
  await panel(page, 'assistant');
  await panel(page, 'find', false);
  await panel(page, 'tasks', false);
  await panel(page, 'outline', false);

  await ask(page, 'Give me a line for the flyer.', 'nine words');
  await newChat(page);
  await ask(page, 'Write a short note to the café about the bike delivery.', 'hazelnuts');
  await newChat(page);
  await ask(page, QUESTION, 'river round');
  const dock = page.locator('app-dock[side="right"]');
  await shoot(page, 'assistant-chat', await around(page, 0, dock));

  await assistantPanel(page).locator('button[aria-label="Chat history"]').first().click();
  await expect(page.getByText('Words for the flyer').last()).toBeVisible();
  await shoot(page, 'assistant-chat-picker', { ...(await around(page, 0, dock)), height: 440 });
  await assistantPanel(page).locator('button[aria-label="Chat history"]').first().click();

  await newChat(page);
  await page.keyboard.press('Control+B');
  await ask(page, REQUEST, 'on the card');
  const editor = page.locator('app-editor').filter({ visible: true }).first();
  const card = editor.locator('app-review-card.change').first();
  await expect(card).toBeVisible();
  await card.click();
  await parkMouse(page);
  await page.waitForTimeout(500);
  const column = await around(page, 0, editor);
  await shoot(page, 'assistant-proposal', { ...column, height: Math.min(column.height, 620) });
});
