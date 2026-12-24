import { expect, test, type Locator } from '@playwright/test';

/** What a scripted model saw by the time of the send, attached to a failure (`ScriptedModel`'s fields). */
export interface SendWitness {
  readonly answered: readonly string[];
  readonly requests: readonly unknown[];
}

/**
 * The owner's message sent from the Assistant's composer in `panel`, waited on as state, not typed blind (the e2e
 * flake diagnosis of 2026-12-19: a click and blind typing while the docks were still rearranging lost the message,
 * and the spec waited 90 s for a card nobody had asked for). The composer must hold the whole message before Enter
 * — typed again from empty while it does not — and the message must stand in the transcript as the owner's
 * (`.tx-you`) after it. On a failure the scripted model's `answered` and the number of its requests are attached.
 */
export async function sendFromComposer(panel: Locator, text: string, witness?: SendWitness): Promise<void> {
  const composer = panel.locator('.assistant-composer .composer-input .cm-content');
  try {
    await expect(async () => {
      await composer.click();
      await composer.press('ControlOrMeta+a');
      await composer.press('Delete');
      await composer.pressSequentially(text);
      await expect(composer).toHaveText(text, { timeout: 5_000 });
    }).toPass({ timeout: 60_000 });
    await composer.press('Enter');
    const head = text.slice(0, 60);
    await expect(panel.locator('.assistant-thread:not([hidden]) .tx-you', { hasText: head }).first()).toBeVisible({ timeout: 30_000 });
  } catch (error) {
    if (witness !== undefined) {
      const body = JSON.stringify({ answered: witness.answered, requests: witness.requests.length }, null, 2);
      await test.info().attach('scripted model at the send', { body, contentType: 'application/json' });
    }
    throw error;
  }
}
