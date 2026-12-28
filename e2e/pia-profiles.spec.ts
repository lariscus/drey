import * as fs from 'node:fs';
import * as path from 'node:path';
import type { ElectronApplication, Page } from '@playwright/test';
import { openAssistant } from './fixtures/assistant-head';
import { expect, test, vaultDirOf } from './fixtures/drey';
import { lastOf, ScriptedModel, systemOf } from './fixtures/scripted-model';
import { workerPort } from './fixtures/worker-port';

/**
 * Several profiles (ADR-0204), in the built app: one is made in the settings, picked in the menu of the model, and answers in the
 * same chat under its name, with its instructions and its rights. Deleted, it answers nothing until he picks another.
 * With `DREY_BOARD_OUT` it writes the pictures.
 */
const OUT = process.env['DREY_BOARD_OUT'] ?? '';
const PORT = workerPort(27539);
const RULES = 'Correct spelling and grammar. Keep my words and my tone. Name what you changed in one line.';
const model = new ScriptedModel([
  { name: 'title', when: { noTools: true, system: /title/i }, reply: { content: 'Guests on Saturday' } },
  { name: 'refused', when: { afterTool: 'vault_write' }, reply: { content: 'I may not write notes.' } },
  // Asks for the tool whether it was offered or not.
  { name: 'writes', when: { user: /Write it down/ }, reply: { toolCalls: [{ name: 'vault_write', args: { path: 'saturday.md', content: 'Soup at seven.', mode: 'create' } }] } },
  { name: 'spelling', when: { user: /spelling/ }, reply: { content: 'Three commas and “mushrom” corrected. Your words are unchanged.' } },
  { name: 'plan', when: { user: /Plan the evening/ }, reply: { content: 'Soup at seven, the risotto at half past. The apples go into the oven when you serve it.' } },
  { name: 'thanks', when: { user: /Thanks/ }, reply: { content: 'Enjoy the evening.' } },
]);

test.use({
  launchArgs: ['--force-device-scale-factor=1'],
  seedVault: { 'welcome.md': '# Welcome\n' },
  appConfig: { llm: { enabled: true, provider: 'openai-compat', baseUrl: `http://127.0.0.1:${PORT}/v1`, apiKey: null, model: 'scripted-model' }, tools: { vault: { enabled: true, write: 'auto' } } },
});
test.beforeAll(() => model.start(PORT));
test.afterAll(() => model.stop());

const thread = (page: Page) => page.locator('.assistant-panel .assistant-thread').first();
const composer = (page: Page) => page.locator('.assistant-panel .assistant-composer').first();
const menuButton = (page: Page) => page.locator('.assistant-panel .model-btn').first();
const profileRow = (page: Page, name: string) => page.locator('.assistant-model-profiles [role="option"]', { hasText: name });
const list = (page: Page) => page.locator('app-settings-profiles');
const own = (page: Page) => page.locator('app-profile-page');
const size = (app: ElectronApplication): Promise<void> => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1400, 1000));

async function ask(page: Page, question: string): Promise<void> {
  await composer(page).locator('.composer-input .cm-content').click();
  await page.keyboard.insertText(question);
  await page.keyboard.press('Enter');
}

async function openProfiles(page: Page): Promise<void> {
  await page.keyboard.press('Control+,');
  const entry = page.locator('app-settings .section-entry', { hasText: 'Profiles' });
  await expect(async () => {
    // A second click on the category folds it again.
    if (!(await entry.isVisible())) {
      await page.locator('app-settings .category', { hasText: 'Assistant' }).click();
    }
    await entry.click({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
}

async function shot(page: Page, name: string): Promise<void> {
  if (OUT === '') {
    return;
  }
  fs.mkdirSync(OUT, { recursive: true });
  for (const scheme of ['light', 'dark'] as const) {
    await page.evaluate((mode) => document.documentElement.setAttribute('data-theme', mode), scheme);
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(OUT, `profiles-${name}-${scheme}.png`) });
  }
}

test('another profile answers in the same chat, under its name and within its rights', async ({ page, electronApp }, testInfo) => {
  test.setTimeout(180_000);
  await size(electronApp);
  await openAssistant(page);
  await ask(page, 'Plan the evening for six people.');
  await expect(thread(page)).toContainText('Soup at seven', { timeout: 30_000 });

  await openProfiles(page);
  await expect(list(page)).toContainText('Default');
  await list(page).locator('[data-action="new-profile"]').click();
  await own(page).locator('#profile-name').fill('Proofreader');
  await own(page).locator('#profile-name').press('Tab');
  await own(page).locator('[data-effort="low"]').click();
  await own(page).locator('#profile-instructions').fill(RULES);
  await own(page).locator('#profile-notes').selectOption('off');
  await expect(own(page).locator('.crumbs')).toContainText('Proofreader');
  await expect(own(page).locator('#profile-web')).not.toBeChecked();
  await shot(page, 'one');
  await own(page).locator('[data-action="back"]').click();
  await expect(list(page).locator('.profile')).toHaveCount(2);
  await expect(list(page)).toContainText('· Low');
  await shot(page, 'list');
  await page.keyboard.press('Escape');

  await menuButton(page).click();
  await profileRow(page, 'Proofreader').click();
  await expect(menuButton(page)).toContainText('Proofreader');
  await expect(composer(page)).toContainText('Message Proofreader');
  await menuButton(page).click();
  await expect(profileRow(page, 'Proofreader')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('.assistant-model-menu')).toContainText("Proofreader's model");
  await shot(page, 'menu');
  await page.keyboard.press('Escape');

  await ask(page, 'Now check the spelling of the note.');
  await expect(thread(page)).toContainText('Three commas', { timeout: 30_000 });
  await expect(thread(page).locator('.tx-name')).toHaveText(['Proofreader']);
  await shot(page, 'answer');
  const [plan, spelling] = [model.answersOf('plan')[0]!, model.answersOf('spelling')[0]!];
  expect([systemOf(plan).includes(RULES), JSON.stringify(spelling.messages).includes(RULES)]).toEqual([false, true]);
  expect([plan.tools.includes('vault_move'), spelling.tools.includes('vault_move'), spelling.tools.includes('vault_read')]).toEqual([true, false, true]);
  // The chat goes on: the other one has read what was said before.
  expect(JSON.stringify(spelling.messages)).toContain('Soup at seven');

  await ask(page, 'Write it down.');
  await expect(thread(page)).toContainText('I may not write notes.', { timeout: 30_000 });
  expect(lastOf(model.answersOf('refused').at(-1)!, 'tool')).toMatch(/error|not/i);
  expect(fs.existsSync(path.join(vaultDirOf(testInfo), 'saturday.md'))).toBe(false);
});

test('a deleted profile answers nothing until he picks another, and Undo brings it back', async ({ page, electronApp }) => {
  test.setTimeout(180_000);
  await size(electronApp);
  await openAssistant(page);
  await openProfiles(page);
  await list(page).locator('.profile').click();
  await expect(own(page).locator('[data-action="delete"]')).toBeDisabled();
  await expect(own(page).locator('[data-action="delete"]')).toHaveAttribute('title', /cannot be deleted/);
  await own(page).locator('[data-action="back"]').click();
  await list(page).locator('[data-action="new-profile"]').click();
  await own(page).locator('#profile-name').fill('Proofreader');
  await own(page).locator('#profile-name').press('Tab');
  await page.keyboard.press('Escape');
  await menuButton(page).click();
  await profileRow(page, 'Proofreader').click();
  await ask(page, 'Now check the spelling of the note.');
  await expect(thread(page).locator('.tx-name')).toHaveText(['Proofreader'], { timeout: 30_000 });

  await openProfiles(page);
  await list(page).locator('.profile', { hasText: 'Proofreader' }).click();
  await own(page).locator('[data-action="delete"]').click();
  await expect(list(page).locator('.profile')).toHaveCount(1);
  await expect(menuButton(page)).toContainText('Deleted profile');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(list(page).locator('.profile')).toHaveCount(2);
  await expect(menuButton(page)).toContainText('Proofreader');
  await list(page).locator('.profile', { hasText: 'Proofreader' }).click();
  await own(page).locator('[data-action="delete"]').click();
  await page.keyboard.press('Escape');

  await ask(page, 'Thanks.');
  await expect(page.locator('.assistant-panel')).toContainText('this profile was deleted', { timeout: 30_000 });
  expect(model.answersOf('thanks')).toEqual([]);
  await menuButton(page).click();
  await expect(profileRow(page, 'Deleted profile')).toHaveAttribute('aria-disabled', 'true');
  await shot(page, 'deleted');
  await profileRow(page, 'Pia').click();
  await expect(menuButton(page)).not.toContainText('Deleted profile');
  await composer(page).locator('.composer-input .cm-content').click();
  await page.keyboard.press('Control+a');
  await ask(page, 'Thanks.');
  await expect(thread(page)).toContainText('Enjoy the evening.', { timeout: 30_000 });
  // Its earlier answer keeps its name; the new one is the default profile's.
  await expect(thread(page).locator('.tx-name')).toHaveText(['Proofreader']);
});
