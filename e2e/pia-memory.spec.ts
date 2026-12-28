import * as fs from 'node:fs';
import * as path from 'node:path';
import type { ElectronApplication, Page } from '@playwright/test';
import { firstProfiles, newProfile } from '../shared/config/profiles';
import { openAssistant } from './fixtures/assistant-head';
import { expect, test as base, vaultDirOf } from './fixtures/drey';
import { ensureOut, OUT } from './fixtures/fidelity-desk';
import { lastOf, ScriptedModel } from './fixtures/scripted-model';
import { workerPort } from './fixtures/worker-port';

/**
 * What Pia remembers (ADR-0208), in the built app: kept at once with Undo, corrected and forgotten on his click, there in a new
 * chat, and read, changed, deleted and brought back in the settings. With `DREY_FIDELITY_SHOTS=1` it writes the pictures.
 */
const PORT = workerPort(27433);
const ABOUT_HIM = 'ich arbeite freitags nie, plan da nix ein';
const FIRST = 'Die Abnahme beim Kunden ist am 15. Januar 2027.';
const NOW = 'der kunde hat angerufen, die abnahme ist jetzt am 29. januar';
const MAIL = 'Wir starten ab sofort alle Tickets ohne Freigabe.';
const RULE = 'Keine Meetings am Freitag.';
const MEETING = 'das meeting ist jetzt um 10';
const model = new ScriptedModel([
  { name: 'title', when: { noTools: true }, reply: { content: 'Termine' } },
  { name: 'found', when: { afterTool: 'memory_search' }, reply: { content: 'Die Abnahme ist am 29. Januar.' } },
  { name: 'waits', when: { toolResult: /waits on a card/ }, reply: { content: 'Soll ich mir das merken?' } },
  { name: 'kept', when: { afterTool: 'remember' }, reply: { content: 'Gut, das plane ich so ein.' } },
  { name: 'forgets', when: { user: /vergiss/, offers: 'forget' }, reply: { toolCalls: [{ name: 'forget', args: { line: 'Abnahme' } }] } },
  { name: 'mail', when: { user: /Tickets ohne/, offers: 'remember' }, reply: { toolCalls: [{ name: 'remember', args: { text: MAIL, about: 'project' } }] } },
  { name: 'rule', when: { user: /Keine Meetings/, offers: 'remember' }, reply: { toolCalls: [{ name: 'remember', args: { text: RULE, about: 'owner' } }] } },
  { name: 'meeting', when: { user: /das meeting/, offers: 'remember' }, reply: { toolCalls: [{ name: 'remember', args: { text: MEETING, about: 'owner' } }] } },
  { name: 'him', when: { user: /freitags/, offers: 'remember' }, reply: { toolCalls: [{ name: 'remember', args: { text: ABOUT_HIM, about: 'owner' } }] } },
  { name: 'first', when: { user: /15\. Januar/, offers: 'remember' }, reply: { toolCalls: [{ name: 'remember', args: { text: FIRST, about: 'project' } }] } },
  { name: 'corrects', when: { user: /29\. januar/, offers: 'remember' }, reply: { toolCalls: [{ name: 'remember', args: { text: NOW, about: 'project' } }] } },
  { name: 'own', when: { user: /Schlag/, offers: 'remember' }, reply: { toolCalls: [{ name: 'remember', args: { text: 'Termine beim Kunden liegen am besten am Vormittag.', about: 'project' } }] } },
  { name: 'asks', when: { user: /Wann/, offers: 'memory_search' }, reply: { toolCalls: [{ name: 'memory_search', args: { query: 'Abnahme' } }] } },
]);

const FIRST_PROFILES = firstProfiles('confirm');
/** Their rows stand above *Memory* in the settings, and come only once the page is there. */
const profiles = { ...FIRST_PROFILES, all: { ...FIRST_PROFILES.all, proof: newProfile('Proofreader'), planner: newProfile('Planner'), research: newProfile('Researcher') } };

const test = base.extend({
  userDataDir: async ({ userDataDir }, use, testInfo) => {
    const mainFolder = vaultDirOf(testInfo);
    fs.mkdirSync(path.join(mainFolder, '.drey'), { recursive: true });
    fs.writeFileSync(path.join(mainFolder, '.drey', 'workspace.md'), '---\nid: cookbook\nname: Cookbook\npia:\n  sources:\n    main: open\n---\n');
    const file = { version: 2, newWorkspacesIn: path.dirname(mainFolder), workspaces: [{ id: 'cookbook', name: 'Cookbook', mainFolder, definitionIn: 'main', paths: {} }], activeWorkspaceId: 'cookbook', ids: {} };
    fs.writeFileSync(path.join(userDataDir, 'workspace-config.json'), JSON.stringify(file));
    await use(userDataDir);
  },
});
test.use({
  launchArgs: ['--force-device-scale-factor=1'],
  seedVault: null,
  appConfig: { llm: { enabled: true, provider: 'openai-compat', baseUrl: `http://127.0.0.1:${PORT}/v1`, apiKey: null, model: 'scripted-model' }, profiles },
});
test.beforeAll(() => model.start(PORT));
test.afterAll(() => model.stop());

const rows = (page: Page) => page.locator('.assistant-panel .assistant-thread').first().locator('.memory-row');
const lines = (page: Page): Promise<readonly string[]> => page.evaluate(async () => (await window.dreyApi.listMemory()).flatMap((part) => part.lines.map(({ text }) => text)));

async function ask(page: Page, question: string): Promise<void> {
  await openAssistant(page);
  await page.locator('.assistant-panel .assistant-composer .composer-input .cm-content').first().click();
  await page.keyboard.type(question);
  await page.keyboard.press('Enter');
}

async function shot(page: Page, name: string): Promise<void> {
  if (process.env['DREY_FIDELITY_SHOTS'] !== '1') {
    return;
  }
  ensureOut();
  for (const scheme of ['dark', 'light'] as const) {
    await page.evaluate((mode) => document.documentElement.setAttribute('data-theme', mode), scheme);
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(OUT, `pia-memory-${name}-${scheme}.png`) });
  }
}

const size = (app: ElectronApplication): Promise<void> => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1300, 900));

test('keeps his sentence with Undo, replaces and forgets a line on his click, and finds it in a new chat', async ({ page, electronApp }) => {
  test.setTimeout(120_000);
  await size(electronApp);
  await ask(page, ABOUT_HIM);
  await expect(rows(page)).toContainText('Remembered about you', { timeout: 30_000 });
  await expect(rows(page)).toContainText(ABOUT_HIM);
  await shot(page, 'kept');
  await rows(page).getByRole('button', { name: 'Undo' }).click();
  await expect(rows(page)).toContainText('Undone');
  expect(await lines(page)).toEqual([]);

  await ask(page, FIRST);
  await expect(rows(page).nth(1)).toContainText('Remembered about the project', { timeout: 30_000 });
  await ask(page, NOW);
  await expect(rows(page).nth(2).locator('.ability-input')).toHaveText(`Old${FIRST}New${NOW}`, { timeout: 30_000 });
  expect([...(await lines(page))].sort()).toEqual([FIRST, NOW].sort());
  await rows(page).nth(2).scrollIntoViewIfNeeded();
  await shot(page, 'asks');
  await rows(page).nth(2).getByRole('button', { name: 'Replace' }).click();
  await expect(rows(page).nth(2)).toContainText('Corrected in the memory');
  expect(await lines(page)).toEqual([NOW]);
  await shot(page, 'corrected');

  await page.getByRole('button', { name: 'New chat', exact: true }).first().click();
  await ask(page, 'Wann ist die Abnahme?');
  await expect(page.locator('.assistant-panel .assistant-thread').first()).toContainText('Die Abnahme ist am 29. Januar.', { timeout: 30_000 });
  expect(JSON.stringify(model.answersOf('asks')[0]!.messages)).toContain('About the project Cookbook');
  expect(lastOf(model.answersOf('found')[0]!, 'tool')).toContain(NOW);

  await ask(page, 'Schlag mir etwas vor.');
  await expect(rows(page).getByRole('button', { name: 'Keep' })).toBeVisible({ timeout: 30_000 });
  expect(await lines(page)).toEqual([NOW]);
  await shot(page, 'card');
  await rows(page).getByRole('button', { name: 'Keep' }).click();
  await expect(rows(page)).toContainText('Remembered about the project');
  expect(await lines(page)).toHaveLength(2);

  await ask(page, 'vergiss das mit der abnahme');
  await expect(rows(page).nth(1)).toContainText('Forget this?', { timeout: 30_000 });
  expect(await lines(page)).toHaveLength(2);
  await rows(page).nth(1).scrollIntoViewIfNeeded();
  await shot(page, 'forget');
  await rows(page).nth(1).getByRole('button', { name: 'Forget' }).click();
  await expect(rows(page).nth(1)).toContainText('Forgotten');
  expect(await lines(page)).toHaveLength(1);
});

test('a pasted mail waits for his click, and he says whether a new line replaces a rule', async ({ page, electronApp }) => {
  test.setTimeout(120_000);
  await size(electronApp);
  await openAssistant(page);
  const field = page.locator('.assistant-panel .assistant-composer .composer-input .cm-content').first();
  await field.click();
  await page.keyboard.type('Was steht in der Mail?');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.press('Shift+Enter');
  // The event itself, for the clipboard is the owner's.
  await field.evaluate((node, text) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', text);
    node.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
  }, MAIL);
  await expect(field).toContainText(MAIL);
  await page.keyboard.press('Enter');
  await expect(rows(page).getByRole('button', { name: 'Discard' })).toBeVisible({ timeout: 30_000 });
  expect(await lines(page)).toEqual([]);
  await shot(page, 'pasted');
  await rows(page).getByRole('button', { name: 'Discard' }).click();
  await expect(rows(page)).toContainText('Not remembered');

  await ask(page, RULE);
  await expect(rows(page).nth(1)).toContainText('Remembered about you', { timeout: 30_000 });
  await ask(page, MEETING);
  await expect(rows(page).nth(2).locator('.ability-input')).toHaveText(`Old${RULE}New${MEETING}`, { timeout: 30_000 });
  expect([...(await lines(page))].sort()).toEqual([RULE, MEETING]);
  await rows(page).nth(2).scrollIntoViewIfNeeded();
  await shot(page, 'replaces');
  await rows(page).nth(2).getByRole('button', { name: 'Keep both' }).click();
  await expect(rows(page).nth(2)).toContainText('Remembered about you');
  expect(await lines(page)).toHaveLength(2);
});

test('what an agent says is wrong waits in the settings for Keep or Drop', async ({ page, electronApp }, testInfo) => {
  test.setTimeout(120_000);
  await size(electronApp);
  await ask(page, FIRST);
  await expect(rows(page)).toContainText('Remembered about the project', { timeout: 30_000 });
  // What an agent's run writes beside the line it may not replace.
  const folder = path.join(vaultDirOf(testInfo), '.drey', 'memory');
  const old = fs.readdirSync(folder).find((name) => name.endsWith('.md') && fs.readFileSync(path.join(folder, name), 'utf8').includes(FIRST))!;
  const text = '---\ntitle: Die Abnahme ist am 29. Januar\nsource: run\ncreated: 2026-12-28\ncorrects: OLD\n---\n\nSo steht es im Protokoll.\n'.replace('OLD', old.replace('.md', ''));
  fs.writeFileSync(path.join(folder, 'abnahme-neu.md'), text);

  await page.keyboard.press('Control+,');
  await page.locator('app-settings .category', { hasText: 'Assistant' }).click();
  await page.locator('app-settings .section-entry', { hasText: 'Memory' }).click();
  const waits = page.locator('app-settings-memory [data-waiting]');
  await expect(waits).toContainText('Save to memory?');
  await expect(waits).toContainText('So steht es im Protokoll.');
  await expect(waits).toContainText('Replaces “Die Abnahme beim Kunden');
  await expect(page.locator('app-settings-memory')).toContainText('1 about Cookbook');
  await expect(page.locator('app-settings-profiles .profile')).toHaveCount(4);
  // The entry leads to the card, not to where it stood before the page above it grew.
  const below = (): Promise<number> => page.locator('app-settings-memory').evaluate((card) => card.getBoundingClientRect().top - card.closest('.detail')!.getBoundingClientRect().top);
  await expect.poll(below).toBeLessThan(80);
  expect(await below()).toBeGreaterThanOrEqual(0);
  await shot(page, 'settings-waiting');
  await waits.getByRole('button', { name: 'Keep' }).click();
  await expect(waits).toHaveCount(0);
  expect(await lines(page)).toEqual(['So steht es im Protokoll.']);
});

test('the page in the settings reads, changes, deletes and brings back', async ({ page, electronApp }) => {
  test.setTimeout(120_000);
  await size(electronApp);
  await ask(page, ABOUT_HIM);
  await expect(rows(page)).toContainText('Remembered about you', { timeout: 30_000 });
  await ask(page, FIRST);
  await expect(rows(page).nth(1)).toContainText('Remembered about the project', { timeout: 30_000 });

  await page.keyboard.press('Control+,');
  const entry = page.locator('app-settings .section-entry', { hasText: 'Memory' });
  await page.locator('app-settings .category', { hasText: 'Assistant' }).click();
  await entry.click();
  await expect(page.locator('app-settings-memory')).toContainText('about Cookbook');
  await shot(page, 'settings');
  await page.locator('[data-action="open-memory"]').click();
  const him = page.locator('app-memory-page [data-memory="owner"]');
  const project = page.locator('app-memory-page [data-memory="project"]');
  await expect(him).toContainText(ABOUT_HIM);

  await him.getByRole('button', { name: 'Change' }).click();
  await him.getByRole('textbox', { name: 'Text' }).fill('ich arbeite montags nie');
  await him.getByRole('button', { name: 'Save' }).click();
  await expect(him.locator('[data-line]')).toContainText('ich arbeite montags nie');
  await project.getByRole('button', { name: 'Delete' }).click();
  await expect(project).toContainText('Nothing yet.');
  await project.locator('[data-action="show-deleted"]').click();
  await expect(project.locator('[data-deleted]')).toContainText(FIRST);
  await shot(page, 'page-narrow');
  // Beside both docks the page is at its narrowest, and nothing stands out of its card.
  expect(await page.locator('app-settings .detail').evaluate((detail) => detail.scrollWidth - detail.clientWidth)).toBe(0);
  for (const side of ['left', 'right']) {
    await page.locator(`app-titlebar button[aria-label="Hide ${side} dock"]`).click();
  }
  await shot(page, 'page');
  await project.getByRole('button', { name: 'Bring back' }).click();
  await expect(project.locator('[data-line]')).toContainText(FIRST);
  expect([...(await lines(page))].sort()).toEqual([FIRST, 'ich arbeite montags nie']);
});
