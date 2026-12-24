/** The moves of the Assistant panel both picture files make. */
import type { Locator, Page } from '@playwright/test';
import { openAssistant } from '../fixtures/assistant-head';
import { expect } from './stage';

export const assistantPanel = (page: Page): Locator => page.locator('app-panel-frame', { has: page.locator('.assistant-panel') }).first();

/** Asks in the open chat and waits for `answer` to stand in the thread. */
export async function ask(page: Page, question: string, answer: string | RegExp): Promise<void> {
  await openAssistant(page);
  const panel = assistantPanel(page);
  await panel.locator('.assistant-composer .composer-input .cm-content').click();
  await page.keyboard.type(question);
  await page.keyboard.press('Enter');
  await expect(panel.locator('.assistant-thread').filter({ visible: true }).first()).toContainText(answer);
  // The turn is over when the send button stops saying Stop.
  await expect(panel.locator('.assistant-composer button[aria-label="Stop"]')).toHaveCount(0);
  await page.waitForTimeout(800);
}

export async function newChat(page: Page): Promise<void> {
  await assistantPanel(page).locator('button[aria-label="New chat"]').first().click();
  await page.waitForTimeout(400);
}
