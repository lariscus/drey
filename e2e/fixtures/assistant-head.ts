import { expect, type Locator, type Page } from '@playwright/test';

/**
 * The Assistant head since req-697: no name menu, and the chat stays. The dock frame's title reads who answers,
 * *Assistant* or with Crew *Pia* (`.assistant-head-speaker`), and names no work; the open document is the composer's chip.
 */

/** Who answers while Crew runs, on Pia's targets and on the Assistant's own chat notes. */
export const PIA = 'Pia';

/** Today as the head names the day's work (`YYYY-MM-DD`, local). */
export function today(now: Date = new Date()): string {
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** The head's title container (its `title` attribute is `Pia · <work>`). */
export const headTitle = (scope: Locator): Locator => scope.locator('.assistant-head-title').first();

/** Who the panel talks to. */
export const headSpeaker = (scope: Locator): Locator => scope.locator('.assistant-head-speaker').first();

/** The panel body is on a registered target (Pia's chats through the engine), not on the Assistant's chat notes. */
export const onTarget = (scope: Locator): Locator => scope.locator('.assistant-panel.on-target').first();

/** The head opens with who answers; her day and a document's chat add theirs (*Pia · Today*, req-813). */
const speaks = (speaker: string): RegExp => new RegExp(`^${speaker}( · |$)`);

/** Checks the head reads the speaker; `work` is kept for the callers of req-585 and is not checked (req-697). */
export async function expectHead(scope: Locator, speaker: string, _work?: string | RegExp, timeout = 30_000): Promise<void> {
  await expect(headSpeaker(scope)).toHaveText(speaks(speaker), { timeout });
}

/**
 * Waits until the panel is on Pia's target. Since req-697 the start places it there once the tickets vault
 * is set up (the day's chats are hers) and no tab change moves it, so there is nothing to focus; `page`
 * stays in the signature for the callers.
 */
export async function showPia(_page: Page, scope: Locator, timeout = 30_000): Promise<void> {
  await expect(onTarget(scope)).toBeVisible({ timeout });
  await expect(headSpeaker(scope)).toHaveText(speaks(PIA), { timeout });
}

/**
 * Since req-425 the Notes layout keeps the Assistant as an icon in the right dock: opens it from the strip
 * (a view that already shows it is left alone).
 */
export async function openAssistant(page: Page): Promise<void> {
  const button = page.locator('app-dock[side="right"] app-dock-strip button[data-widget="assistant"]').first();
  const composer = page.locator('.assistant-panel .assistant-composer').first();
  // The strip registers the plugin panels late: wait for the icon, press it only while the panel is not open.
  await expect(button).toBeVisible({ timeout: 30_000 });
  await expect(async () => {
    if (!(await composer.isVisible()) && (await button.getAttribute('aria-pressed')) !== 'true') {
      await button.click();
    }
    await expect(composer).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
}

/** Unfolds the right dock from the title bar's toggle when it is folded (a view such as Work keeps Mission Control there). */
export async function unfoldRightDock(page: Page): Promise<void> {
  const toggle = page.locator('app-titlebar .dock-toggle[data-dock-toggle="right"]');
  await expect(toggle).toBeVisible();
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') {
    await toggle.click();
  }
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
}
