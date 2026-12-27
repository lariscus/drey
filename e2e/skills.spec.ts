import * as fs from 'node:fs';
import * as path from 'node:path';
import type { Locator } from '@playwright/test';
import { openAssistant } from './fixtures/assistant-head';
import { sendFromComposer } from './fixtures/composer-send';
import { expect, test, type Page } from './fixtures/drey';
import { ensureOut, OUT, sizeWindow } from './fixtures/fidelity-desk';
import { lastOf, ScriptedModel, systemOf } from './fixtures/scripted-model';
import { ASK, FIRST_RULE, SEED, SKILL, SKILL_MODEL, USED_FOR } from './fixtures/skill-scenario';
import { workerPort } from './fixtures/worker-port';

/**
 * A skill of the owner's (ADR-0181): made and changed in the chat, put into use by his press, taken by the next
 * request, and still that version after the file changed from outside. The model is scripted. With
 * `DREY_FIDELITY_SHOTS=1` it writes the pictures.
 */
const PORT = workerPort(42163);
const model = new ScriptedModel(SKILL_MODEL);
test.beforeAll(() => model.start(PORT));
test.afterAll(() => model.stop());

test.use({
  seedVault: SEED,
  launchArgs: ['--force-device-scale-factor=1'],
  appConfig: {
    plugins: { disabled: ['sample', 'tickets', 'browser', 'drawio', 'ocr'] },
    spellcheck: { enabled: false },
    appearance: { theme: 'dark' },
    llm: { enabled: true, provider: 'openai-compat', baseUrl: `http://127.0.0.1:${PORT}/v1`, apiKey: null, model: 'scripted-model' },
  },
});

const panelOf = (page: Page): Locator => page.locator('.assistant-panel').first();
const line = (page: Page): Locator => page.locator('app-skill-line .skill-line').first();
const state = (page: Page): Locator => line(page).locator('.state');
const use = (page: Page): Locator => line(page).locator('.use');

async function send(page: Page, text: string, answer: string): Promise<void> {
  await sendFromComposer(panelOf(page), text, model);
  await expect(panelOf(page).getByText(answer).last()).toBeVisible({ timeout: 30_000 });
}

const newChat = (page: Page): Promise<void> => page.getByRole('button', { name: 'New chat' }).first().click();

async function shot(page: Page, name: string): Promise<void> {
  if (process.env['DREY_FIDELITY_SHOTS'] === '1') {
    ensureOut();
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(OUT, `${name}.png`) });
  }
}

test('made in the chat, put into use by the press, taken by the next request, and kept when the file changes', async ({ page, electronApp, vaultDir }) => {
  await sizeWindow(electronApp);
  await openAssistant(page);

  await send(page, ASK.make, 'A first draft is open beside this chat');
  await expect(state(page)).toHaveText(/Draft\s*· not in use yet/);
  await expect(page.locator('app-tab-strip, .tabs').first()).toContainText('Reports');
  await expect(page.locator('app-editor .cm-content').first()).toContainText(USED_FOR);
  await expect(panelOf(page).locator('.changed-note')).toHaveText(/Reports\s*new/);
  await shot(page, 'skills-1');

  await send(page, ASK.round, 'All three are in.');
  await expect(panelOf(page).locator('.changed-note').last()).toHaveText(/Reports\s*3 places/);
  // A draft goes along with nothing: the model never heard of it as a skill.
  expect(model.requests.some((request) => systemOf(request).includes('- Reports:'))).toBe(false);
  await shot(page, 'skills-2');

  await use(page).click();
  await expect(state(page)).toHaveText(/In use\s*since \d\d:\d\d/);
  await expect(use(page)).toBeDisabled();
  await shot(page, 'skills-2-in-use');

  await newChat(page);
  await send(page, ASK.report, 'The report keeps to one page.');
  expect(systemOf(model.answersOf('read')[0]!)).toContain(`- Reports: ${USED_FOR}`);
  await expect(panelOf(page).getByText(/skill Reports/).first()).toBeVisible();
  await shot(page, 'skills-3');

  // A sync, a program or he himself changes the file: what is in use stays what he pressed.
  const file = path.join(vaultDir, SKILL);
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(`- ${FIRST_RULE}\n`, ''));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await send(page, ASK.again, 'The report keeps to one page.');
  expect(lastOf(model.answersOf('report').at(-1)!, 'tool')).toContain(FIRST_RULE);
});
