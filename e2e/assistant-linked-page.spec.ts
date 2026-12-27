import * as http from 'node:http';
import { openAssistant } from './fixtures/assistant-head';
import { sendFromComposer } from './fixtures/composer-send';
import { reloadApp, test, expect, type ElectronApplication, type Locator, type Page } from './fixtures/drey';
import { arrangeDocks, sizeWindow } from './fixtures/fidelity-desk';
import { openMenu } from './fixtures/menu';
import { lastOf, ScriptedModel, type ScriptedRule } from './fixtures/scripted-model';
import { shoot } from './fixtures/window-shot';
import { workerPort } from './fixtures/worker-port';

/**
 * After a tab of the owner's was read, an address that only a page names opens on his word alone, and a link in the
 * answer shows its whole address (ADR-0183). The site is invented and stands on this computer.
 */
const MODEL_PORT = workerPort(27375);
const SITE_PORT = workerPort(27376);
const SITE = `http://ferries.example:${SITE_PORT}`;
const TIMETABLE = `${SITE}/timetable?day=2027-07-10`;
const QUESTION = 'Is there a later ferry on our way back? Our booking is open in a tab.';
const MUCH = 'The crossing takes 55 minutes. Please be at the pier 30 minutes before departure. '.repeat(12);
const PAGES: Readonly<Record<string, string>> = {
  '/news': `<title>News</title><h1>News</h1><p>${MUCH}</p><a href="/timetable?day=2027-07-10">Timetable for 10 July</a>`,
  '/timetable?day=2027-07-10': `<title>Timetable</title><h1>Timetable</h1><p>16:10, 18:40.</p><p>${MUCH}</p>`,
};
const visited: string[] = [];
const site = http.createServer(({ url = '' }, response) => {
  visited.push(url);
  response.writeHead(200, { 'content-type': 'text/html' }).end(`<!doctype html><html lang="en"><body>${PAGES[url] ?? ''}</body></html>`);
});

const tripIn = (list: string): string => /(tab-\w+): My trip/.exec(list)?.[1] ?? 'none';
const rules: ScriptedRule[] = [
  { name: 'news', when: { offers: 'web_tabs_list', user: /later ferry/, test: ({ messages }) => messages.at(-1)?.role === 'user' }, reply: { toolCalls: [{ name: 'web_fetch', args: { url: `${SITE}/news` } }] } },
  { name: 'timetable', when: { afterTool: 'web_tab_read' }, reply: { toolCalls: [{ name: 'web_fetch', args: { url: TIMETABLE } }] } },
  { name: 'read', when: { afterTool: 'web_tabs_list' }, reply: (request) => ({ toolCalls: [{ name: 'web_tab_read', args: { tab: tripIn(lastOf(request, 'tool')) } }] }) },
  { name: 'answer', when: { afterTool: 'web_fetch', toolResult: /18:40/ }, reply: { content: `Yes. You are booked for 16:10, and a later ferry leaves at 18:40. See the [timetable for 10 July](${TIMETABLE}).` } },
  { name: 'list', when: { afterTool: 'web_fetch', toolResult: /News/ }, reply: { toolCalls: [{ name: 'web_tabs_list', args: {} }] } },
  { name: 'declined', when: { afterTool: 'web_fetch' }, reply: { content: 'I did not open the timetable.' } },
];
const model = new ScriptedModel(rules);

test.beforeAll(async () => {
  await model.start(MODEL_PORT);
  await new Promise<void>((resolve) => site.listen(SITE_PORT, '127.0.0.1', resolve));
});
test.afterAll(async () => {
  await model.stop();
  site.closeAllConnections();
  await new Promise((resolve) => site.close(resolve));
});
test.beforeEach(() => {
  visited.length = 0;
  model.requests.length = 0;
  model.answered.length = 0;
});

test.use({
  launchEnv: { DREY_E2E_WEB_SITES: `ferries.example:${SITE_PORT}` },
  appConfig: {
    appearance: { theme: 'dark' },
    llm: { enabled: true, provider: 'openai-compat', baseUrl: `http://127.0.0.1:${MODEL_PORT}/v1`, apiKey: null, model: 'scripted-model' },
    tools: { vault: { write: 'auto' }, tasks: { enabled: false }, templates: { enabled: false, write: 'auto' }, webFetch: { enabled: true, approval: 'allow', searchForms: false }, webSearch: { enabled: false }, servers: [] },
  },
});

const panelOf = (page: Page): Locator => page.locator('.assistant-panel').first();
const rowsOf = (page: Page): Locator => panelOf(page).locator('.assistant-thread').first();

async function ask(page: Page, app: ElectronApplication): Promise<Locator> {
  await sizeWindow(app);
  await arrangeDocks(page, { left: ['Files'], shown: ['Files'], collapsed: [], flexes: {} });
  await reloadApp(page);
  await app.evaluate(({ session }) => session.fromPartition('persist:webtab').protocol.handle('https', () => new Response('<!doctype html><html lang="en"><title>My trip</title><body style="font:16px Georgia;padding:40px"><h1>My trip</h1><p>Way back: Saturday, 10 July 2027, 16:10 from Norderwiek harbour.</p></body></html>', { headers: { 'content-type': 'text/html' } })));
  await openMenu(page, 'File');
  await page.locator('app-menu-button .mb-sub .row', { hasText: 'New browser tab' }).click();
  await page.locator('.drey-browser-toolbar input').fill('https://ferries.example/my-trip');
  await page.locator('.drey-browser-toolbar input').press('Enter');
  await expect.poll(() => app.evaluate(({ webContents }) => webContents.getAllWebContents().some((one) => one.getTitle() === 'My trip'))).toBe(true);
  await openAssistant(page);
  await panelOf(page).locator('.composer-meta button[aria-label^="Web: "][aria-pressed="false"]').click({ timeout: 3000 }).catch(() => undefined);
  await sendFromComposer(panelOf(page), QUESTION, model);
  const question = page.getByRole('dialog', { name: 'Open this address?' });
  await expect(question.locator('.args')).toHaveText(TIMETABLE, { timeout: 30_000 });
  expect(visited).toEqual(['/news']);
  return question;
}

test('a linked page opens on his word, and the link in the answer shows where it leads', async ({ page, electronApp }) => {
  const question = await ask(page, electronApp);
  await expect(question.getByRole('button', { name: /Always/ })).toHaveCount(0);
  await shoot(electronApp, 'linked-page-question');
  await question.getByRole('button', { name: 'Allow' }).click();
  const link = rowsOf(page).locator('.chat-link-web', { hasText: 'timetable for 10 July' });
  await expect(link).toBeVisible({ timeout: 30_000 });
  expect(visited).toEqual(['/news', '/timetable?day=2027-07-10']);
  // The answer is drawn anew when its turn is over, so the link is looked up each time.
  await expect.poll(() => link.evaluate((node) => getComputedStyle(node.nextElementSibling!, '::before').content)).toContain(TIMETABLE);
  await shoot(electronApp, 'linked-page-answer');
});

test('a linked page he denies is not asked for by a single request', async ({ page, electronApp }) => {
  const question = await ask(page, electronApp);
  await question.getByRole('button', { name: 'Deny' }).click();
  await expect(rowsOf(page)).toContainText('I did not open the timetable.', { timeout: 30_000 });
  expect(visited).toEqual(['/news']);
});
