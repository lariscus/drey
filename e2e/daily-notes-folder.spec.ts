import * as fs from 'node:fs';
import * as path from 'node:path';
import { openAssistant } from './fixtures/assistant-head';
import { sendFromComposer } from './fixtures/composer-send';
import { test as base, expect, reloadApp, vaultDirOf } from './fixtures/drey';
import { ScriptedModel } from './fixtures/scripted-model';
import { tabSelector } from './fixtures/tabs';
import { workerPort } from './fixtures/worker-port';

/**
 * Two projects and a separate notes folder (ADR-0149): a day's note lies in the notes folder, also when the Assistant
 * writes it, a link in the project names it, or its draft stood open before the folder was chosen.
 */
const PORT = workerPort(4830);
const now = new Date();
const [YEAR, MONTH, DATE] = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((part) => String(part).padStart(2, '0'));
const DAY = `${YEAR}-${MONTH}-${DATE}`;
const REL = `daily/${YEAR}/${MONTH}/${DAY}.md`;

const FOLDERS = [
  { id: 'harbour', name: 'Harbour', project: true },
  { id: 'garden', name: 'Garden', project: true },
  { id: 'notebook', name: 'Notebook', project: false },
];

const test = base.extend<{ chosen: boolean }>({
  chosen: [true, { option: true }],
  // The list of workspaces is there before Drey starts: the folders come from it, no plain vault is registered.
  userDataDir: async ({ userDataDir, chosen }, use, testInfo) => {
    const root = path.dirname(vaultDirOf(testInfo));
    const workspaces = FOLDERS.filter(({ project }) => project || chosen).map(({ id, name, project }) => ({ id, name, mainFolder: path.join(root, id), definitionIn: 'main', paths: {}, ...(project ? {} : { notesOnly: true }) }));
    for (const { id, name } of FOLDERS) {
      fs.mkdirSync(path.join(root, id, '.drey'), { recursive: true });
      fs.writeFileSync(path.join(root, id, '.drey', 'workspace.md'), `---\nid: ${id}\nname: ${name}\n---\n`);
    }
    fs.writeFileSync(path.join(root, 'harbour', 'Plan.md'), `# Plan\n\n[[${REL.replace('.md', '')}]]\n`);
    const file = { version: 2, newWorkspacesIn: root, workspaces, activeWorkspaceId: 'harbour', ...(chosen ? { notesWorkspaceId: 'notebook' } : {}), ids: {} };
    fs.writeFileSync(path.join(userDataDir, 'workspace-config.json'), JSON.stringify(file));
    await use(userDataDir);
  },
});

const noteIn = (vaultDir: string, folder: string): string => path.join(path.dirname(vaultDir), folder, REL);
const textIn = (vaultDir: string, folder: string): string => (fs.existsSync(noteIn(vaultDir, folder)) ? fs.readFileSync(noteIn(vaultDir, folder), 'utf8') : '');

test.describe('a day’s note beside a project', () => {
  test.use({
    seedVault: null,
    appConfig: {
      daily: { openOnStartup: false },
      llm: { enabled: true, provider: 'openai-compat', baseUrl: `http://127.0.0.1:${PORT}/v1`, apiKey: null, model: 'scripted-model' },
      tools: { vault: { write: 'auto' } },
    },
  });

  test('is written into the notes folder when the Assistant names it in the project', async ({ page, vaultDir }) => {
    const write = { name: 'vault_write', args: { path: REL, content: 'Pay the berth fee\n', mode: 'append' } };
    const model = new ScriptedModel([
      { name: 'title', when: { noTools: true }, reply: { content: 'Berth' } },
      { name: 'write', when: { offers: 'vault_write', user: /berth fee/ }, times: 1, reply: { toolCalls: [write] } },
    ]);
    await model.start(PORT);
    try {
      await openAssistant(page);
      await sendFromComposer(page.locator('app-panel-frame', { has: page.locator('.assistant-panel') }), 'Add the berth fee to the note of today', model);
      await expect.poll(() => model.answersOf('fallback').length, { timeout: 30_000 }).toBeGreaterThan(0);
    } finally {
      await model.stop();
    }
    expect([textIn(vaultDir, 'harbour'), textIn(vaultDir, 'notebook')]).toEqual(['', 'Pay the berth fee\n']);
  });

  test('is opened in the notes folder by a link in the project', async ({ page, vaultDir }) => {
    await page.locator('app-files-panel .node.file', { hasText: 'Plan.md' }).click();
    await page.locator('app-editor .cm-content').getByText(DAY).first().click({ modifiers: ['ControlOrMeta'] });
    await expect(page.locator(tabSelector('.active'))).toHaveAttribute('title', REL);
    await page.locator('app-editor .cm-content').click();
    await page.keyboard.type('Rope');
    await page.keyboard.press('ControlOrMeta+s');
    await expect.poll(() => textIn(vaultDir, 'notebook')).toContain('Rope');
    expect(textIn(vaultDir, 'harbour')).toBe('');
  });
});

test.describe('a draft from before the notes folder was chosen', () => {
  test.use({ seedVault: null, chosen: false, appConfig: { daily: { openOnStartup: true } } });

  test('is saved into the notes folder, also after a restart', async ({ page, vaultDir }) => {
    await page.locator('app-editor .cm-content').click();
    await page.keyboard.type('Rope');
    await page.evaluate((folder) => window.dreyApi.setNotesFolder(folder), path.join(path.dirname(vaultDir), 'notebook'));
    await reloadApp(page);
    await expect(page.locator('app-editor .cm-content')).toContainText('Rope');
    await page.locator('app-editor .cm-content').click();
    await page.keyboard.press('ControlOrMeta+s');
    await expect.poll(() => textIn(vaultDir, 'notebook') + textIn(vaultDir, 'harbour')).toContain('Rope');
    expect(textIn(vaultDir, 'harbour')).toBe('');
  });
});
