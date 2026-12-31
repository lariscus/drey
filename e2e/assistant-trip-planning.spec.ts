import * as fs from 'node:fs';
import * as http from 'node:http';
import * as path from 'node:path';
import { openAssistant } from './fixtures/assistant-head';
import { test as base, expect, reloadApp, vaultDirOf, type ElectronApplication, type Page } from './fixtures/drey';
import { sendFromComposer } from './fixtures/composer-send';
import { arrangeDocks, ensureOut, OUT, sizeWindow } from './fixtures/fidelity-desk';
import { ScriptedModel } from './fixtures/scripted-model';
import { workerPort } from './fixtures/worker-port';

/**
 * A holiday planned with Pia, with a model that may not read private folders while one folder is private: what a page says
 * goes into the plan at once and can be taken back (ADR-0225), and she finds what was said in an earlier chat (ADR-0226).
 * The model and the search are scripted. With `DREY_FIDELITY_SHOTS=1` it writes the pictures.
 */
const MODEL_PORT = workerPort(27471);
const SEARCH_PORT = workerPort(27472);
const PLAN = '# Crete\n\n## Getting there\n\nFerry from Piraeus, price open.\n\n## Days\n\n- Day 1: arrive in Heraklion\n- Day 2: Knossos\n';
const EARLIER = 'chats/2026/12/2026-12-03-ferry-to-crete.md';
const chat = (title: string, question: string, answer: string, head = ''): string =>
  `---\nkind: chat\ntitle: "${title}"\n${head}---\n\n## User \u2014 2026-12-03T19:12:00\n\n${question}\n\n## Pia \u2014 2026-12-03T19:12:20\n\n${answer}\n`;

const model = new ScriptedModel([
  { name: 'title', when: { noTools: true }, reply: { content: 'Crete' } },
  { name: 'edited', when: { afterTool: 'vault_edit' }, reply: { content: 'The plan now has the price of the night ferry: 43 euros on deck, 78 euros in a cabin.' } },
  { name: 'edit', when: { afterTool: 'web_search' }, reply: { toolCalls: [{ name: 'vault_edit', args: { path: 'Travel/Crete.md', edits: [{ old_text: 'Ferry from Piraeus, price open.', new_text: 'Night ferry from Piraeus at 21:00: 43 euros on deck, 78 euros in a cabin.' }] } }] } },
  { name: 'found', when: { afterTool: 'vault_search' }, reply: { content: 'In the chat *Ferry to Crete* of 3 December you said that you want a **cabin on the way there** and the deck on the way back.' } },
  { name: 'web', when: { offers: 'web_search', user: /ferry cost/ }, reply: { toolCalls: [{ name: 'web_search', args: { query: 'night ferry Piraeus Heraklion fare' } }] } },
  { name: 'look', when: { offers: 'vault_search', user: /did we say/ }, reply: { toolCalls: [{ name: 'vault_search', args: { query: 'cabin', chats: true } }] } },
  { name: 'after', when: { user: /Thank you/ }, reply: { content: 'You are welcome.' } },
]);
const search = http.createServer((_request, response) =>
  response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ results: [{ title: 'Night ferries', url: 'https://ferries.example/crete', content: 'Deck 43 euros, cabin 78 euros.' }] })),
);

const test = base.extend({
  userDataDir: async ({ userDataDir }, use, testInfo) => {
    const mainFolder = vaultDirOf(testInfo);
    const files = {
      '.drey/workspace.md': '---\nid: notes\nname: Notes\npia:\n  folders:\n    main/Health: private\n---\n',
      'Travel/Crete.md': PLAN,
      [EARLIER]: chat('Ferry to Crete', 'I want a cabin on the way there, and the deck is fine on the way back.', 'Noted: a cabin there, the deck back.'),
      'chats/2026/12/2026-12-04-clinic.md': chat('Clinic', 'Which cabin is the doctor in?', 'Cabin 4.', 'readPrivate: true\n'),
    };
    for (const [name, text] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(mainFolder, name)), { recursive: true });
      fs.writeFileSync(path.join(mainFolder, name), text);
    }
    const workspaces = { version: 2, newWorkspacesIn: path.dirname(mainFolder), workspaces: [{ id: 'notes', name: 'Notes', mainFolder, definitionIn: 'main', paths: {} }], activeWorkspaceId: 'notes', ids: {} };
    fs.writeFileSync(path.join(userDataDir, 'workspace-config.json'), JSON.stringify(workspaces));
    await use(userDataDir);
  },
});

test.use({
  seedVault: null,
  appConfig: {
    appearance: { theme: 'light' },
    llm: { enabled: true, provider: 'openai-compat', baseUrl: `http://127.0.0.1:${MODEL_PORT}/v1`, apiKey: null, model: 'scripted-model', mayReadPrivate: false },
    tools: { vault: { write: 'confirm' }, webSearch: { enabled: true, provider: 'searxng', apiKey: '', baseUrl: `http://127.0.0.1:${SEARCH_PORT}`, approval: 'allow' } },
  },
});
test.beforeAll(async () => {
  await model.start(MODEL_PORT);
  await new Promise<void>((resolve) => search.listen(SEARCH_PORT, '127.0.0.1', resolve));
});
test.afterAll(async () => {
  await model.stop();
  await new Promise((resolve) => search.close(resolve));
});

const thread = (page: Page) => page.locator('.assistant-panel .assistant-thread').first();

async function start(page: Page, app: ElectronApplication): Promise<void> {
  await sizeWindow(app);
  await arrangeDocks(page, { left: ['Files'], shown: ['Files'], collapsed: [], flexes: {} });
  await reloadApp(page);
  await openAssistant(page);
}

async function shot(page: Page, name: string): Promise<void> {
  if (process.env['DREY_FIDELITY_SHOTS'] === '1') {
    ensureOut();
    await page.mouse.move(2, 2);
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(OUT, `${name}.png`) });
  }
}

test('what the web says goes into a plan that is not open, and Undo takes it back', async ({ page, electronApp }, testInfo) => {
  const plan = path.join(vaultDirOf(testInfo), 'Travel', 'Crete.md');
  await start(page, electronApp);
  await page.locator('.assistant-panel .composer-meta button[aria-label^="Web: "]').click();
  await sendFromComposer(page.locator('.assistant-panel').first(), 'What does the night ferry cost? Put it into the plan for Crete.');
  await expect(thread(page).getByText('43 euros on deck')).toBeVisible({ timeout: 30_000 });
  expect(fs.readFileSync(plan, 'utf8')).toContain('78 euros in a cabin');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const line = thread(page).locator('.changed-note');
  await expect(line).toContainText('Crete.md');
  await line.locator('.changed-note-open').click();
  await expect(page.locator('app-change-bar .count [role="status"]')).toHaveText(/^1 place/);
  await shot(page, 'plan-after-web');
  await line.locator('.changed-note-undo').click();
  await expect.poll(() => fs.readFileSync(plan, 'utf8')).toBe(PLAN);
});

test('she finds what was said in an earlier chat, a private one stays closed, and the chat goes on', async ({ page, electronApp }) => {
  await start(page, electronApp);
  await sendFromComposer(page.locator('.assistant-panel').first(), 'What did we say about the cabin on the ferry?');
  await expect(thread(page).getByText('cabin on the way there')).toBeVisible({ timeout: 30_000 });
  const told = model.answersOf('found').at(-1)!.messages.filter(({ role }) => role === 'tool').map(({ content }) => String(content)).join('\n');
  expect(told).toContain(`${EARLIER} \u2014 Ferry to Crete`);
  expect(told).toContain('The owner, 2026-12-03 19:12:');
  expect(told).toContain('[1 chat not searched: closed to this model]');
  expect(told).not.toMatch(/doctor|Cabin 4/);
  await shot(page, 'answer-from-earlier-chat');
  await sendFromComposer(page.locator('.assistant-panel').first(), 'Thank you');
  await expect(thread(page).getByText('You are welcome.')).toBeVisible({ timeout: 30_000 });
});
