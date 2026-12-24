import * as fs from 'node:fs';
import * as path from 'node:path';
import { expect, type Locator, type Page } from '@playwright/test';

/** The Terminal plugin's shared seed, switches and panel helpers (used by `e2e/terminal.spec.ts`). */
/** The plugin is off by default (`defaultEnabled: false`, req-601c): the owner's switch puts it in `plugins.enabled`. */
export const ENABLED = { plugins: { disabled: ['sample', 'tickets'], enabled: ['terminal'] } };
export const PINNED = { terminal: { 'config.json': JSON.stringify({ defaultProfile: 'windows-powershell' }) } };

export const SEED: Record<string, string> = {
  'Weekly plan.md': '# Weekly plan\n\nRelease week: tests green, the signing step in the checklist, then the build.\n\nThe test watcher keeps running in the terminal below while I write.\n',
  'Build server.md': '# Build server\n',
  'Release checklist.md': '# Release checklist\n',
};

export function panel(page: Page): Locator {
  return page.locator('app-panel-frame', { has: page.locator('.term-body') });
}

/** Types a line into the focused pane's shell (Windows PowerShell). */
export async function run(page: Page, screen: Locator, line: string): Promise<void> {
  await screen.click();
  await page.keyboard.type(line);
  await page.keyboard.press('Enter');
}

/** Waits until a pane's shell answers: it runs `echo` into a file of the vault. */
export async function shellReady(page: Page, screen: Locator, file: string): Promise<void> {
  await expect(async () => {
    await run(page, screen, `Set-Content -Path ${path.basename(file)} -Value ok`);
    await expect.poll(() => fs.existsSync(file), { timeout: 4_000 }).toBe(true);
  }).toPass({ timeout: 40_000 });
}

export async function firstPrompt(page: Page): Promise<Locator> {
  const frame = panel(page);
  await expect(frame.locator('.term-tab')).toHaveCount(1, { timeout: 30_000 });
  await expect(frame.locator('.term-tab-label').first()).toHaveText(/PowerShell|cmd|drey/i);
  const screen = frame.locator('.term-pane .term-screen').first();
  await expect(screen.locator('.xterm')).toBeVisible({ timeout: 20_000 });
  return screen;
}

/**
 * D-185: a view of the frame opens its bottom dock folded, so Notes starts with the Terminal waiting there and
 * nothing of it loaded. This is the owner's step that shows it: the title bar's button.
 */
export async function showTerminal(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Show bottom dock' }).click();
}
