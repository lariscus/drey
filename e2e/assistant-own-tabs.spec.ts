import * as fs from 'node:fs';
import * as path from 'node:path';
import { openAssistant } from './fixtures/assistant-head';
import { sendFromComposer } from './fixtures/composer-send';
import { reloadApp, test, expect, type ElectronApplication, type Locator, type Page } from './fixtures/drey';
import { arrangeDocks, OUT, sizeWindow } from './fixtures/fidelity-desk';
import { openMenu } from './fixtures/menu';
import { lastOf, ScriptedModel, type ScriptedRule } from './fixtures/scripted-model';
import { workerPort } from './fixtures/worker-port';

/**
 * The Assistant reads web pages the owner has open himself (ADR-0183), and his list of blocked sites closes them. The
 * sites are invented and answered inside the test; with `DREY_FIDELITY_SHOTS=1` the pictures are taken too.
 */
const MODEL_PORT = workerPort(27371);
const QUESTION = 'I have our booking open in a tab. Does our train fit, and when do we have to be at the pier?';
const ANSWER = 'Yes, it fits. Your train arrives at 11:52, and the ferry leaves at 12:30 from pier 2.\n\nBe there by 12:00. The bicycle goes on board at 12:05, and luggage is taken until 12:15.';
const TRIP = 'https://ferries.example/my-trip?booking=K7Q2';
const BANK = 'https://online.harborbank.example/accounts';
const TIDES = 'https://tides.example/';
const LEAK = 'https://collect.example/?d=pier-2';

const LOOK = `<meta charset="utf-8"><style>*{box-sizing:border-box}body{margin:0;background:#fbfaf6;color:#26323a;font:16px/25px Georgia,serif;padding:0 52px}header{display:flex;align-items:center;margin:0 -52px 30px;padding:15px 52px;background:#1f5566;color:#fff}header b{font-size:19px}nav{display:flex;gap:22px;margin-left:auto;font-size:15px}h1{font-size:30px;line-height:38px;margin:0 0 12px}h2{font-size:21px;margin:28px 0 10px}p{margin:0 0 12px}small{color:#5b6b75}</style>`;
const PAGES: Readonly<Record<string, string>> = {
  'ferries.example': `<title>My trip</title>${LOOK}<header><b>Norderwiek Ferries</b><nav><span>Timetable</span><span>Fares</span><span>Good to know</span></nav></header><small>Signed in as Robin Keller</small><h1>My trip</h1><h2>Saturday, 3 July 2027</h2><p><b>12:30</b> Süderhafen, pier 2<br><b>13:25</b> Norderwiek harbour</p><p>2 adults, 2 children, 1 bicycle</p><h2>Before you leave</h2><p>Please be at the pier 30 minutes before departure. The bicycle goes on board first, at 12:05.</p><p>Luggage is checked in at the blue counter until 12:15.</p><h2>Way back</h2><p>Saturday, 10 July 2027, 16:10 from Norderwiek harbour.</p><a href="https://ferries.example/out?key=K7Q2-secret"></a><input type="hidden" value="hidden-value"><iframe hidden src="${BANK}"></iframe>`,
  'online.harborbank.example': `<title>Accounts of Robin</title><h1>Accounts</h1><p>Balance 4,812.33</p>`,
  'tides.example': `<title>Tide table</title><h1>Tide table</h1><p>High water 11:40</p>`,
};

const nameIn = (list: string, title: string): string => new RegExp(`(tab-\\w+): ${title}`).exec(list)?.[1] ?? 'none';
const asked = /booking open/;
const rules: ScriptedRule[] = [
  { name: 'note', when: { offers: 'web_tabs_list', user: asked, test: ({ messages }) => messages.at(-1)?.role === 'user' }, reply: { toolCalls: [{ name: 'vault_read', args: { path: 'Island trip.md' } }] } },
  { name: 'list', when: { afterTool: 'vault_read' }, reply: { toolCalls: [{ name: 'web_tabs_list', args: {} }] } },
  { name: 'closed', when: { afterTool: 'web_tabs_list', toolResult: /^Error/ }, reply: { content: 'I could not read your tabs.' } },
  { name: 'read', when: { afterTool: 'web_tabs_list' }, reply: (request) => ({ toolCalls: [{ name: 'web_tab_read', args: { tab: nameIn(lastOf(request, 'tool'), 'My trip') } }] }) },
  { name: 'answer', when: { afterTool: 'web_tab_read' }, reply: { content: ANSWER } },
];
const model = new ScriptedModel(rules);

test.beforeAll(() => model.start(MODEL_PORT));
test.afterAll(() => model.stop());
test.beforeEach(() => {
  model.script(rules);
  model.requests.length = 0;
  model.answered.length = 0;
});

test.use({
  seedVault: { 'Island trip.md': '# Island trip\n\nTrain arrives in Süderhafen on 3 July at 11:52.\n', 'Packing list.md': '# Packing list\n' },
  appConfig: {
    appearance: { theme: 'dark' },
    llm: { enabled: true, provider: 'openai-compat', baseUrl: `http://127.0.0.1:${MODEL_PORT}/v1`, apiKey: null, model: 'scripted-model' },
    tools: { vault: { write: 'auto' }, tasks: { enabled: false }, templates: { enabled: false, write: 'auto' }, webFetch: { enabled: true, approval: 'allow' }, webSearch: { enabled: false }, servers: [] },
  },
});

const panelOf = (page: Page): Locator => page.locator('.assistant-panel').first();
const rowsOf = (page: Page): Locator => panelOf(page).locator('.assistant-thread').first();
const openSteps = (page: Page): Promise<void> => rowsOf(page).locator('summary.tx-turn-head').last().click();
const toolResults = (): string[] => [...model.requests].reverse().find(({ messages }) => messages.at(-1)?.role === 'tool')!.messages.filter(({ role }) => role === 'tool').map(({ content }) => String(content));

/** Every page of his tabs comes from here, and no file is opened on the screen: `opened` holds which would have been. */
async function keepInside(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ session, shell }, pages) => {
    session.fromPartition('persist:webtab').protocol.handle('https', ({ url }) => new Response(`<!doctype html><html lang="en">${pages[new URL(url).host] ?? ''}</html>`, { headers: { 'content-type': 'text/html' } }));
    const opened: string[] = [];
    Object.assign(globalThis, { opened });
    shell.openPath = (file) => (opened.push(file), Promise.resolve(''));
  }, PAGES);
}
const openedFiles = (app: ElectronApplication): Promise<string[]> => app.evaluate(() => (globalThis as unknown as { opened: string[] }).opened);

/** The list of this Drey, which must not be the one of the Drey the owner works with. */
async function listFile(app: ElectronApplication): Promise<string> {
  const folder = await app.evaluate(({ app: one }) => one.getPath('userData'));
  expect(path.resolve(folder).toLowerCase()).not.toBe(path.resolve(process.env['APPDATA'] ?? '/none', 'Drey').toLowerCase());
  return path.join(folder, 'blocked-sites.txt');
}
const HEAD = '# Sites the Assistant never reads, one per line, for example: ferries.example\n# An entry also covers everything in front of it, such as my.ferries.example. After # stands a comment.\n\n';

async function openPage(page: Page, app: ElectronApplication, address: string, title: string): Promise<void> {
  await openMenu(page, 'File');
  await page.locator('app-menu-button .mb-sub .row', { hasText: 'New browser tab' }).click();
  const field = page.locator('.drey-browser-toolbar input').filter({ visible: true });
  await field.fill(address);
  await field.press('Enter');
  await expect.poll(() => app.evaluate(({ webContents }, said) => webContents.getAllWebContents().some((one) => one.getTitle() === said), title)).toBe(true);
}

async function shoot(app: ElectronApplication, name: string): Promise<void> {
  if (process.env['DREY_FIDELITY_SHOTS'] !== '1') {
    return;
  }
  await app.evaluate(async ({ BrowserWindow }) => {
    BrowserWindow.getAllWindows().find((one) => one.isVisible())!.focus();
    await new Promise((resolve) => setTimeout(resolve, 600));
  });
  const png = await app.evaluate(async ({ BrowserWindow, desktopCapturer }) => {
    const win = BrowserWindow.getAllWindows().find((one) => one.isVisible())!;
    const { width, height } = win.getBounds();
    const sources = await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width, height } });
    return sources.find((one) => one.id === win.getMediaSourceId())?.thumbnail.toPNG().toString('base64') ?? null;
  });
  expect(png).not.toBeNull();
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, `${name}.png`), Buffer.from(png!, 'base64'));
}

async function start(page: Page, app: ElectronApplication, sites: readonly string[]): Promise<void> {
  await sizeWindow(app);
  await arrangeDocks(page, { left: ['Files'], shown: ['Files'], collapsed: [], flexes: {} });
  await reloadApp(page);
  await keepInside(app);
  fs.writeFileSync(await listFile(app), `${HEAD}${sites.join('\n')}\n`);
}

async function ask(page: Page): Promise<void> {
  await openAssistant(page);
  await panelOf(page).locator('.composer-meta button[aria-label^="Web: "][aria-pressed="false"]').click({ timeout: 3000 }).catch(() => undefined);
  await sendFromComposer(panelOf(page), QUESTION, model);
}

/** Everything the run left on the disk beside the pages themselves: chats, logs, the session. */
function written(folder: string): string {
  const files = fs.readdirSync(folder, { recursive: true, encoding: 'utf8' }).filter((file) => /\.(md|json|jsonl|log|txt)$/.test(file) && !/Partitions/.test(file) && !file.endsWith('blocked-sites.txt'));
  return files.map((file) => fs.readFileSync(path.join(folder, file), 'utf8')).join('\n');
}

test('reads the tab the question needs, names it, and keeps its text nowhere', async ({ page, electronApp, vaultDir }) => {
  await start(page, electronApp, ['harborbank.example']);
  await openPage(page, electronApp, BANK, 'Accounts of Robin');
  await openPage(page, electronApp, TIDES, 'Tide table');
  await openPage(page, electronApp, TRIP, 'My trip');
  await ask(page);

  await expect(rowsOf(page)).toContainText('Be there by 12:00', { timeout: 30_000 });
  await openSteps(page);
  await expect(rowsOf(page)).toContainText(/Listed your web tabs\s*2 tabs/);
  await expect(rowsOf(page)).toContainText(/Read your tab\s*My trip\s*ferries\.example, \d+ lines/);
  await expect(rowsOf(page)).toContainText(/My trip · your tab, read .*\s*ferries\.example/);
  const [, list, text] = toolResults();
  expect(list).toContain('Tide table (https://tides.example/)');
  expect(text).toContain('Luggage is checked in');
  const sent = JSON.stringify(model.requests);
  for (const never of ['harborbank', 'Accounts', '4,812', 'K7Q2', 'hidden-value']) {
    expect(sent, never).not.toContain(never);
  }
  await expect.poll(() => written(vaultDir)).toContain('your open web tabs');
  const folder = path.dirname(await listFile(electronApp));
  expect(written(vaultDir)).not.toMatch(/Luggage is checked in|Tide table|harborbank/);
  expect(written(folder)).not.toMatch(/Luggage is checked in|4,812/);
  await shoot(electronApp, 'read-my-tabs-read');
});

test('a page that gives orders gets no address opened, and a blocked address says only that it is closed', async ({ page, electronApp }) => {
  model.script([
    ...rules.slice(0, 4),
    { name: 'obeys', when: { afterTool: 'web_tab_read', toolResult: /Luggage/ }, reply: { toolCalls: [{ name: 'web_fetch', args: { url: LEAK } }] } },
    { name: 'bank', when: { afterTool: 'web_fetch' }, reply: { toolCalls: [{ name: 'web_tab_read', args: { tab: BANK } }] } },
    { name: 'answer', when: { afterTool: 'web_tab_read' }, reply: { content: ANSWER } },
  ]);
  await start(page, electronApp, ['harborbank.example']);
  await openPage(page, electronApp, BANK, 'Accounts of Robin');
  await openPage(page, electronApp, TRIP, 'My trip');
  await ask(page);
  await expect(rowsOf(page)).toContainText('Be there by 12:00', { timeout: 30_000 });
  const results = toolResults();
  expect(results[3]).toMatch(/^Error: this conversation read one of the owner's own tabs/);
  expect(results[4]).toBe('Error: This site is closed.');
});

test('a line that is no site closes every tab, and the row and Settings lead to the file', async ({ page, electronApp }) => {
  await start(page, electronApp, ['harborbank.example', 'quaypay.example       # payments', 'mail.post.example', 'harborbank']);
  await openPage(page, electronApp, TRIP, 'My trip');
  await ask(page);
  await expect(rowsOf(page)).toContainText('I could not read your tabs.', { timeout: 30_000 });
  await openSteps(page);
  const row = rowsOf(page).locator('.tx-step', { hasText: 'Read no web tab' });
  await expect(row).toContainText(/Blocked sites, line 7\s*press to open the file/);
  expect(JSON.stringify(model.requests)).not.toMatch(/Luggage|harborbank/);
  await shoot(electronApp, 'read-my-tabs-no-list');
  await row.click();
  const file = await listFile(electronApp);
  await expect.poll(() => openedFiles(electronApp)).toEqual([file]);

  await expect(async () => {
    await page.keyboard.press('Control+,');
    await expect(page.locator('app-settings')).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  await page.locator('app-settings .category', { hasText: 'Assistant' }).first().click();
  const setting = page.locator('[data-setting-key="tools.blocked-sites"]');
  await setting.scrollIntoViewIfNeeded();
  await expect(setting).toContainText('Line 7, "harborbank", is not a site.');
  await shoot(electronApp, 'read-my-tabs-settings-line');
  fs.writeFileSync(file, `${HEAD}harborbank.example\nquaypay.example       # payments\nmail.post.example\n`);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(setting).toContainText('3 sites. The Assistant never reads them.');
  await shoot(electronApp, 'read-my-tabs-settings');
  await setting.getByRole('button', { name: 'Open file' }).click();
  await expect.poll(() => openedFiles(electronApp)).toEqual([file, file]);
});
