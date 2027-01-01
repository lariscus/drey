import * as fs from 'node:fs';
import * as path from 'node:path';
import type { Locator } from '@playwright/test';
import { openAssistant } from './fixtures/assistant-head';
import { sendFromComposer } from './fixtures/composer-send';
import { expect, test, type ElectronApplication, type Page } from './fixtures/drey';
import { ensureOut, OUT, sizeWindow } from './fixtures/fidelity-desk';
import { lastOf, ScriptedModel, systemOf } from './fixtures/scripted-model';
import { ASK, FIRST_RULE, REPORTS, SEED, SKILL, SKILL_MODEL, USED_FOR } from './fixtures/skill-scenario';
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
    // As Drey comes; the fixture's base has writing switched off.
    tools: { vault: { write: 'confirm' } },
    llm: { enabled: true, provider: 'openai-compat', baseUrl: `http://127.0.0.1:${PORT}/v1`, apiKey: null, model: 'scripted-model' },
  },
});

const panelOf = (page: Page): Locator => page.locator('.assistant-panel').first();
const line = (page: Page): Locator => page.locator('app-skill-line .skill-line').first();
const state = (page: Page): Locator => line(page).locator('.skill-state');
const use = (page: Page): Locator => line(page).locator('.use');

async function send(page: Page, text: string, answer: string): Promise<void> {
  await sendFromComposer(panelOf(page), text, model);
  await expect(panelOf(page).getByText(answer).last()).toBeVisible({ timeout: 30_000 });
}

async function settings(page: Page): Promise<Locator> {
  await page.keyboard.press('Control+,');
  const entry = page.locator('app-settings .section-entry', { hasText: 'Skills' });
  if (!(await entry.isVisible())) {
    await page.locator('app-settings .category', { hasText: 'Pia' }).click();
  }
  await entry.click();
  return page.locator('app-settings-skills');
}
const row = (list: Locator, name: string): Locator => list.locator('tbody tr').filter({ has: list.page().locator('.name', { hasText: name }) });

/** The window of the pictures: the files on the left, the chat with the whole height on the right. */
async function start(page: Page, app: ElectronApplication): Promise<void> {
  await sizeWindow(app);
  await openAssistant(page);
  for (const panel of ['Calendar', 'Search', 'Tasks', 'Outline']) {
    await page.locator('app-dock-strip').getByRole('button', { name: `Hide ${panel}` }).click();
  }
}

const newChat = (page: Page): Promise<void> => page.getByRole('button', { name: 'New chat', exact: true }).first().click();

async function shot(page: Page, name: string): Promise<void> {
  if (process.env['DREY_FIDELITY_SHOTS'] === '1') {
    ensureOut();
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(OUT, `${name}.png`) });
  }
}

test('made in the chat, put into use by the press, taken by the next request, and kept when the file changes', async ({ page, electronApp, vaultDir }) => {
  await start(page, electronApp);

  await send(page, ASK.make, 'A first draft is open beside this chat');
  await expect(state(page)).toHaveText(/Draft\s*· not in use yet/);
  await expect(page.locator('.strip .tab.active .name').first()).toHaveText('Reports');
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
  await panelOf(page).locator('.tx-answer .tx-reply').last().hover();
  await panelOf(page).locator('.tx-details').last().click();
  await expect(page.locator('.usage-skill').first()).toHaveText(/Reports/);
  await shot(page, 'skills-3-details');
  await page.keyboard.press('Escape');
  await page.mouse.move(600, 600);

  // A sync, a program or he himself changes the file: what is in use stays what he pressed.
  const file = path.join(vaultDir, SKILL);
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(`- ${FIRST_RULE}\n`, ''));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await send(page, ASK.again, 'The report keeps to one page.');
  expect(lastOf(model.answersOf('report').at(-1)!, 'tool')).toContain(FIRST_RULE);
});

test.describe('a skill that is there', () => {
  test.use({ seedVault: { ...SEED, ...REPORTS } });

  test('put into use, changed, tried as a draft, switched off, and called by name', async ({ page, electronApp, vaultDir }) => {
    fs.writeFileSync(path.join(vaultDir, path.dirname(SKILL), 'sources.md'), '| Source | Date |\n|---|---|\n');
    fs.writeFileSync(path.join(vaultDir, path.dirname(SKILL), 'logo.png'), new Uint8Array([0x89, 0x50, 0x4e, 0x47]));
    fs.writeFileSync(path.join(vaultDir, path.dirname(SKILL), 'addresses.csv'), Buffer.from('Name;M\u00fcller', 'latin1'));
    await start(page, electronApp);
    let list = await settings(page);
    await expect(list.locator('tbody .name')).toHaveText(['Holiday planning', 'Minutes', 'Reports', 'Autotag', 'Structure note (lossless)']);
    await expect(row(list, 'Reports').getByRole('switch')).toBeDisabled();
    await row(list, 'Holiday planning').getByRole('button', { name: /^Open/ }).click();
    await use(page).click();
    await expect(state(page)).toHaveText(/In use/);
    list = await settings(page);
    await row(list, 'Reports').getByRole('button', { name: /^Open/ }).click();
    await expect(page.locator('app-editor .cm-content').first()).toContainText('Start with the answer');
    // What goes into use with the text is there to read before the press.
    const beside = page.locator('app-skill-files').first();
    // So is what does not go along, with the reason.
    await expect(beside.getByRole('button', { name: 'addresses.csv' })).toHaveAttribute('title', /not a UTF-8 text file/);
    await expect(beside.getByRole('button', { name: 'logo.png' })).toBeDisabled();
    await beside.getByRole('button', { name: 'sources.md' }).click();
    await expect(beside.locator('pre')).toContainText('| Source | Date |');
    await shot(page, 'skills-2-files');
    await beside.getByRole('button', { name: 'sources.md' }).click();
    await use(page).click();
    await expect(state(page)).toHaveText(/In use/);

    await send(page, ASK.improve, 'Both are in the skill.');
    await expect(state(page)).toHaveText(/In use: version of .*changed since/);
    await expect(panelOf(page).locator('.changed-note').last()).toHaveText(/Reports\s*2 places/);
    await page.locator('app-change-bar .view-seg', { hasText: 'Changes' }).click();
    await shot(page, 'skills-5');
    await page.locator('app-change-bar .count').click();
    await shot(page, 'skills-5-menu');
    const since = page.getByRole('menuitemradio', { name: 'Since the version in use' });
    await expect(since).toHaveAttribute('aria-checked', 'true');
    await since.click();

    await line(page).locator('.try').click();
    await expect(panelOf(page).getByText('Reports, draft')).toBeVisible();
    await shot(page, 'skills-2-try');

    list = await settings(page);
    await expect(row(list, 'Reports').locator('.version')).toHaveText(/In use since .* The file has changed since\./);
    await shot(page, 'skills-4');
    const [files, chat] = ['left', 'right'].map((side) => page.locator(`app-titlebar .dock-toggle[data-dock-toggle="${side}"]`));
    await files!.click();
    await chat!.click();
    await shot(page, 'skills-4-wide');
    await files!.click();
    await chat!.click();
    await row(list, 'Reports').getByRole('switch').click();
    await page.keyboard.press('Escape');

    await newChat(page);
    const input = panelOf(page).locator('.assistant-composer .composer-input .cm-content');
    await input.click();
    await input.pressSequentially('/');
    await expect(page.getByText('Planning a trip').first()).toBeVisible();
    await shot(page, 'skills-4-slash');
    await input.pressSequentially('holi');
    const rows = panelOf(page).locator('.cm-tooltip-autocomplete li');
    await expect(rows).toHaveCount(1);
    await input.press('Backspace');
    await input.press('i');
    await input.press('Enter'); // faster than the list: it waits for its entry
    await expect(input).not.toContainText('/holi');
    await expect(panelOf(page).locator('.assistant-composer')).toContainText('Holiday planning');
    await input.pressSequentially(ASK.trip);
    await shot(page, 'skills-4-chip');
    await send(page, ASK.trip, 'Day one is for the harbour.');
    const asked = model.answersOf('trip')[0]!;
    expect(lastOf(asked, 'user')).toContain('Days first, then places to stay.');
    expect(systemOf(asked)).not.toContain('- Reports:');

    list = await settings(page);
    await list.getByRole('button', { name: 'New skill' }).click();
    expect(await input.evaluate((el) => el.textContent)).toBe('Create a skill for ');
    await expect(input).toBeFocused();
    await shot(page, 'skills-new');
  });
});
