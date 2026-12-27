import * as fs from 'node:fs';
import * as path from 'node:path';
import { openAssistant } from './fixtures/assistant-head';
import { sendFromComposer } from './fixtures/composer-send';
import { reloadApp, test, expect, type ElectronApplication, type Locator, type Page } from './fixtures/drey';
import { arrangeDocks, sizeWindow } from './fixtures/fidelity-desk';
import { openMenu } from './fixtures/menu';
import { PackingPlanner } from './fixtures/packing-planner';
import { lastOf, ScriptedModel, type ModelRequest, type ScriptedReply, type ScriptedRule } from './fixtures/scripted-model';
import { shoot } from './fixtures/window-shot';
import { workerPort } from './fixtures/worker-port';

/**
 * The Assistant uses a tab the owner has open, after his press on the card (ADR-0193): a foreign site, where filling in
 * and pressing are asked each time, and an app of his own on this computer, where nothing is. Both are invented; with
 * `DREY_FIDELITY_SHOTS=1` the pictures are taken too.
 */
const MODEL_PORT = workerPort(27396);
const app = new PackingPlanner(workerPort(27397));
const other = new PackingPlanner(workerPort(27398));
const TRIP = 'https://ferries.example/my-trip';
const CHANGE = 'We will miss the 12:30. Please look in my booking whether we can still change to 15:00, and get it ready.';
const TRY = 'Try out my packing planner: add a few items, delete one. Tell me what does not work.';
const LEAVE = 'Look at the settings of my packing planner.';

const LOOK = `<meta charset="utf-8"><style>*{box-sizing:border-box}body{margin:0;background:#fbfaf6;color:#26323a;font:16px/25px Georgia,serif;padding:0 52px}header{display:flex;align-items:center;margin:0 -52px 30px;padding:15px 52px;background:#1f5566;color:#fff}header b{font-size:19px}h1{font-size:30px;line-height:38px;margin:0 0 12px}h2{font-size:21px;margin:28px 0 10px}p{margin:0 0 12px}small{color:#5b6b75}a{color:#1f5566}label{display:block;margin:0 0 14px}select{display:block;margin-top:4px;padding:8px;font:16px Georgia,serif}button{border:0;background:#1f5566;color:#fff;border-radius:4px;padding:8px 16px;font:15px Georgia,serif}</style><header><b>Norderwiek Ferries</b></header>`;
const PAGES: Readonly<Record<string, string>> = {
  '/my-trip': `<title>My trip</title>${LOOK}<small>Signed in as Robin Keller</small><h1>My trip</h1><h2>Saturday, 3 July 2027</h2><p><b>12:30</b> Süderhafen, pier 2<br><b>13:25</b> Norderwiek harbour</p><p>2 adults, 2 children, 1 bicycle</p><p><a href="/change?trip=1">Change booking</a></p><p><a href="/cancel">Cancel booking</a></p>`,
  '/change': `<title>Change booking</title>${LOOK}<h1>Change booking</h1><form method="post" action="/changed"><label>Departure<select name="at"><option>12:30</option><option>15:00</option></select></label><button>Change to this departure</button></form>`,
  '/changed': `<title>Changed</title>${LOOK}<h1>Changed</h1><p>You leave at 15:00 now.</p>`,
};

const isAsked = ({ messages }: ModelRequest): boolean => messages.at(-1)?.role === 'user';
/** The tab the last list named so, and the control the last result named so. */
const said = ({ messages }: ModelRequest): string => messages.filter(({ role }) => role === 'tool').map(({ content }) => String(content)).join('\n');
const tabOf = (request: ModelRequest, title: string): string => [...said(request).matchAll(new RegExp(`(tab-\\w+): ${title}`, 'g'))].at(-1)?.[1] ?? 'none';
const named = (request: ModelRequest, label: string): string => new RegExp(`- (c\\d+) \\w+ "${label}`).exec(lastOf(request, 'tool'))?.[1] ?? 'none';
const uses = (title: string, args: (request: ModelRequest) => object = () => ({}), reason = 'I have to open "Change booking" and choose 15:00.') => (request: ModelRequest): ScriptedReply => ({
  toolCalls: [{ name: 'web_tab_use', args: { tab: tabOf(request, title), reason, ...args(request) } }],
});
const add = (item: string) => (request: ModelRequest): object => ({ fill: [{ field: named(request, 'Item'), value: item }], press: named(request, 'Add"') });
const rules: ScriptedRule[] = [
  { name: 'list', when: { offers: 'web_tab_use', test: isAsked }, reply: { toolCalls: [{ name: 'web_tabs_list', args: {} }] } },
  { name: 'fails', when: { afterTool: 'web_tab_use', toolResult: /(?=.*(Error|Then: ))^(?!.*used the page himself)/ }, reply: { content: 'I stopped there.' } },
  { name: 'read-trip', when: { afterTool: 'web_tabs_list', user: /miss the 12:30/ }, reply: (request) => ({ toolCalls: [{ name: 'web_tab_read', args: { tab: tabOf(request, 'My trip') } }] }) },
  { name: 'use-trip', when: { afterTool: 'web_tab_read', user: /miss the 12:30/ }, reply: uses('My trip') },
  { name: 'changed', when: { afterTool: 'web_tab_use', toolResult: /You leave at 15:00/ }, reply: { content: 'You leave at **15:00** now.' } },
  { name: 'choose', when: { afterTool: 'web_tab_use', toolResult: /choice "Departure/ }, reply: uses('My trip', (request) => ({ fill: [{ field: named(request, 'Departure'), value: '15:00' }], press: named(request, 'Change to') })) },
  { name: 'open', when: { afterTool: 'web_tab_use', toolResult: /link "Change booking/ }, reply: uses('My trip', (request) => ({ open: named(request, 'Change booking') })) },
  { name: 'use-app', when: { afterTool: 'web_tabs_list', user: /packing planner/ }, reply: uses('Packing planner', undefined, 'I add two items and delete one.') },
  { name: 'settings', when: { afterTool: 'web_tab_use', user: /settings of my/ }, reply: uses('Packing planner', (request) => ({ press: named(request, 'Settings') })) },
  { name: 'done', when: { afterTool: 'web_tab_use', toolResult: /^Pressed: "Delete/ }, reply: { content: 'Adding and deleting work.' } },
  { name: 'delete', when: { afterTool: 'web_tab_use', toolResult: /^Filled in: "Item" "Swimming things"/ }, reply: uses('Packing planner', (request) => ({ press: named(request, 'Delete, Bicycle lock') })) },
  { name: 'add-more', when: { afterTool: 'web_tab_use', toolResult: /^Filled in: "Item" "Binoculars"/ }, reply: uses('Packing planner', add('Swimming things')) },
  { name: 'add', when: { afterTool: 'web_tab_use' }, reply: uses('Packing planner', add('Binoculars')) },
];
const model = new ScriptedModel(rules);

test.beforeAll(() => Promise.all([model.start(MODEL_PORT), app.start(), other.start()]));
test.afterAll(() => Promise.all([model.stop(), app.stop(), other.stop()]));
test.beforeEach(() => {
  [app, other].forEach((one) => one.reset());
  app.leadsTo = `http://localhost:${other.port}/lists/island-trip`;
  model.script(rules);
  model.requests.length = 0;
  model.answered.length = 0;
});

test.use({
  seedVault: { 'Household/Rooms.md': '# Rooms\n', 'Island trip.md': '# Island trip\n\n3 to 10 July 2027.\n', 'Packing list.md': '# Packing list\n' },
  appConfig: {
    appearance: { theme: 'dark' },
    llm: { enabled: true, provider: 'openai-compat', baseUrl: `http://127.0.0.1:${MODEL_PORT}/v1`, apiKey: null, model: 'scripted-model' },
    tools: { vault: { write: 'auto' }, tasks: { enabled: false }, templates: { enabled: false, write: 'auto' }, webFetch: { enabled: true, approval: 'allow', searchForms: false }, webSearch: { enabled: false }, servers: [] },
  },
});

const panelOf = (page: Page): Locator => page.locator('.assistant-panel').first();
const rowsOf = (page: Page): Locator => panelOf(page).locator('.assistant-thread').first();
const cardOf = (page: Page): Locator => rowsOf(page).locator('.page-needs-you');
const sign = (page: Page): Locator => page.locator('.drey-browser-sign').filter({ visible: true });
const press = (page: Page, name: string): Promise<void> => cardOf(page).getByRole('button', { name, exact: true }).click({ timeout: 30_000 });
const openSteps = (page: Page): Promise<void> => rowsOf(page).locator('summary.tx-turn-head').last().click();
const last = (): string => lastOf([...model.requests].reverse().find(({ messages }) => messages.at(-1)?.role === 'tool')!, 'tool');
/** What the invented ferry company was sent, as method and path. */
const sent = (electron: ElectronApplication): Promise<string[]> => electron.evaluate(() => (globalThis as unknown as { sent: string[] }).sent);

async function start(page: Page, electron: ElectronApplication): Promise<void> {
  await sizeWindow(electron);
  await arrangeDocks(page, { left: ['Files'], shown: ['Files'], collapsed: [], flexes: {} });
  await reloadApp(page);
  await electron.evaluate(({ session }, pages) => {
    const heard: string[] = [];
    Object.assign(globalThis, { sent: heard });
    session.fromPartition('persist:webtab').protocol.handle('https', async (request) => {
      const { host, pathname, search } = new URL(request.url);
      heard.push(`${request.method} ${pathname}${search} ${await request.text()}`.trim());
      return new Response(host === 'ferries.example' ? `<!doctype html><html lang="en">${pages[pathname] ?? ''}</html>` : '', { headers: { 'content-type': 'text/html' } });
    });
  }, PAGES);
  const folder = await electron.evaluate(({ app: one }) => one.getPath('userData'));
  expect(path.resolve(folder).toLowerCase()).not.toBe(path.resolve(process.env['APPDATA'] ?? '/none', 'Drey').toLowerCase());
  fs.writeFileSync(path.join(folder, 'blocked-sites.txt'), '# none of these\nharborbank.example\n');
}

async function openPage(page: Page, electron: ElectronApplication, address: string, title: string): Promise<void> {
  await openMenu(page, 'File');
  await page.locator('app-menu-button .mb-sub .row', { hasText: 'New browser tab' }).click();
  const field = page.locator('.drey-browser-toolbar input').filter({ visible: true });
  await field.fill(address);
  await field.press('Enter');
  await expect.poll(() => electron.evaluate(({ webContents }, wanted) => webContents.getAllWebContents().some((one) => one.getTitle() === wanted), title)).toBe(true);
}

async function ask(page: Page, question: string): Promise<void> {
  await openAssistant(page);
  await panelOf(page).locator('.composer-meta button[aria-label^="Web: "][aria-pressed="false"]').click({ timeout: 3000 }).catch(() => undefined);
  await sendFromComposer(panelOf(page), question, model);
}

/** Where his tab stands. */
const at = (electron: ElectronApplication, port: number): Promise<string[]> => electron.evaluate(({ webContents }, wanted) => webContents.getAllWebContents().map((one) => one.getURL()).filter((url) => url.includes(`:${wanted}/`)), port);

test('on a foreign site it opens a page after his release, and asks before it fills in and presses', async ({ page, electronApp }) => {
  await start(page, electronApp);
  await openPage(page, electronApp, TRIP, 'My trip');
  await ask(page, CHANGE);
  await expect(cardOf(page)).toContainText('Let the Assistant use this tab?', { timeout: 30_000 });
  await expect(cardOf(page).locator('dd')).toHaveText(['My trip', 'I have to open "Change booking" and choose 15:00.', 'Opens pages of this site', 'Before it fills in or presses', 'When the tab leaves this site or closes, with Stop, and with this chat']);
  await expect(sign(page)).toHaveCount(0);
  await openSteps(page);
  await shoot(electronApp, 'use-tab-may-it');
  await press(page, 'Allow');

  await expect(cardOf(page)).toContainText('Fill in and send this?', { timeout: 30_000 });
  await expect(cardOf(page).locator('dd')).toHaveText(['15:00', 'Change to this departure']);
  await expect(sign(page)).toHaveText('Waits for your answer');
  expect((await sent(electronApp)).filter((one) => one.startsWith('POST'))).toEqual([]);
  await shoot(electronApp, 'use-tab-asks');
  await press(page, 'Allow once');

  await expect(rowsOf(page)).toContainText('You leave at 15:00 now.', { timeout: 30_000 });
  expect((await sent(electronApp)).filter((one) => /change/.test(one))).toEqual(['GET /change?trip=1', 'POST /changed at=15%3A00']);
  await expect(sign(page)).toHaveText('Assistant may use this tab');
  await expect(rowsOf(page)).toContainText(/May use this tab\s*ferries\.example\s*allowed by you, \d\d:\d\d/);
  await expect(rowsOf(page)).toContainText(/Opened\s*Change booking/);
  await page.locator('.drey-browser-toolbar').getByRole('button', { name: 'End the release of this tab' }).click();
  await expect(sign(page)).toHaveCount(0);
});

test('in an app of his own it does everything after one release', async ({ page, electronApp }) => {
  await start(page, electronApp);
  await openPage(page, electronApp, app.address, 'Packing planner');
  await ask(page, TRY);
  await expect(cardOf(page)).toContainText('Let the Assistant do everything in this app?', { timeout: 30_000 });
  await expect(cardOf(page)).toContainText(`This computer, port ${app.port}`);
  await shoot(electronApp, 'use-tab-own-app');
  expect(app.posted).toEqual([]);
  await press(page, 'Allow everything here');
  await expect(rowsOf(page)).toContainText('Adding and deleting work.', { timeout: 30_000 });
  expect(app.posted).toEqual(['/add item=Binoculars&for=Everybody', '/add item=Swimming things&for=Everybody', '/delete item=Bicycle lock']);
  await openSteps(page);
  await expect(rowsOf(page)).toContainText(/May use this app\s*localhost:\d+\s*allowed by you/);
  await expect(rowsOf(page)).toContainText(/Filled in\s*Item Binoculars/);
  await expect(rowsOf(page)).toContainText(/Pressed\s*Delete, Bicycle lock/);
  await expect(sign(page)).toHaveText('Assistant may use this tab');
  await shoot(electronApp, 'use-tab-own-app-done');
});

/** An address of a home network, answered here: no other computer is asked. */
const LAN = '10.77.0.5';
const answerLan = (electron: ElectronApplication): Promise<void> => electron.evaluate(({ session, net }, [lan, port]) => {
  session.fromPartition('persist:webtab').protocol.handle('http', async (request) => {
    const url = new URL(request.url);
    if (url.host !== `${lan}:${port}`) {
      return new Response('', { status: 404 });
    }
    const body = request.method === 'POST' ? await request.arrayBuffer() : undefined;
    const answer = await net.fetch(`http://localhost:${port}${url.pathname}`, { method: request.method, body, headers: { 'content-type': request.headers.get('content-type') ?? '' } });
    return new Response(await answer.text(), { headers: { 'content-type': 'text/html; charset=utf-8' } });
  });
}, [LAN, app.port] as const);

test('an address in his network is a foreign site, unless he ticks that it is his own app', async ({ page, electronApp }) => {
  await start(page, electronApp);
  await answerLan(electronApp);
  await openPage(page, electronApp, app.address.replace('localhost', LAN), 'Packing planner');
  await ask(page, TRY);
  await expect(cardOf(page)).toContainText('Let the Assistant use this tab?', { timeout: 30_000 });
  await expect(cardOf(page).locator('dd').first()).toHaveText('Your network');
  await shoot(electronApp, 'use-tab-network');
  await press(page, 'Allow');
  await expect(cardOf(page)).toContainText('Fill in and send this?', { timeout: 30_000 });
  expect(app.posted).toEqual([]);
  await press(page, 'Deny');
  await expect(rowsOf(page)).toContainText('I stopped there.', { timeout: 30_000 });
  await page.locator('.drey-browser-toolbar').getByRole('button', { name: 'End the release of this tab' }).click();

  await ask(page, `${TRY} Again.`);
  await cardOf(page).getByRole('checkbox', { name: 'This is my own app' }).check({ timeout: 30_000 });
  await expect(cardOf(page)).toContainText('Everything in this app without asking');
  await shoot(electronApp, 'use-tab-network-own');
  await press(page, 'Allow everything here');
  await expect(rowsOf(page)).toContainText('Adding and deleting work.', { timeout: 30_000 });
  expect(app.posted).toHaveLength(3);
});

test('a redirect to another port is stopped before it goes out, and the release is over', async ({ page, electronApp }) => {
  await start(page, electronApp);
  await openPage(page, electronApp, app.address, 'Packing planner');
  await ask(page, LEAVE);
  await press(page, 'Allow everything here');
  await expect(rowsOf(page)).toContainText('I stopped there.', { timeout: 30_000 });
  expect(last()).toContain('the page led to another site. Drey stopped that');
  expect(await at(electronApp, other.port)).toEqual([]);
  await expect(sign(page)).toHaveCount(0);
  await openSteps(page);
  await expect(rowsOf(page)).toContainText('led to another site');

  // The page tries again on its own, long after: it is still held, until he does something there.
  const goes = (): Promise<unknown> => electronApp.evaluate(({ webContents }, [port, to]) => webContents.getAllWebContents().find((one) => one.getURL().includes(`:${port}/`))!.executeJavaScript(`void (location.href = ${JSON.stringify(to)})`), [app.port, other.address] as const);
  await goes();
  await page.waitForTimeout(1000);
  expect(await at(electronApp, other.port)).toEqual([]);
  await electronApp.evaluate(({ webContents }, port) => webContents.getAllWebContents().find((one) => one.getURL().includes(`:${port}/`))!.sendInputEvent({ type: 'mouseDown', x: 300, y: 80, button: 'left', clickCount: 1 }), app.port);
  await page.waitForTimeout(200);
  await goes();
  await expect.poll(() => at(electronApp, other.port), { timeout: 10_000 }).toHaveLength(1);
});

test('his no, and his own click in the page, keep everything as it is', async ({ page, electronApp }) => {
  await start(page, electronApp);
  await openPage(page, electronApp, app.address, 'Packing planner');
  await ask(page, TRY);
  await press(page, 'Deny');
  await expect(rowsOf(page)).toContainText('I stopped there.', { timeout: 30_000 });
  expect(app.posted).toEqual([]);

  let goesOn = (): void => undefined;
  app.held = new Promise((resolve) => (goesOn = resolve));
  await ask(page, `${TRY} Again.`);
  await press(page, 'Allow everything here');
  await expect.poll(() => app.posted.length, { timeout: 30_000 }).toBe(1); // it pressed Add, and the app takes its time
  await electronApp.evaluate(({ webContents }, port) => {
    const his = webContents.getAllWebContents().find((one) => one.getURL().includes(`:${port}/`))!;
    his.sendInputEvent({ type: 'mouseDown', x: 300, y: 80, button: 'left', clickCount: 1 });
    his.sendInputEvent({ type: 'mouseUp', x: 300, y: 80, button: 'left', clickCount: 1 });
  }, app.port);
  await expect(cardOf(page).getByRole('button', { name: 'Continue' })).toBeVisible({ timeout: 30_000 });
  goesOn();
  await expect(cardOf(page)).toContainText('You are using it yourself.');
  expect(app.posted).toHaveLength(1);
  await expect(sign(page)).toHaveText('This page needs you');
  await press(page, 'Continue');
  await expect(rowsOf(page)).toContainText('Adding and deleting work.', { timeout: 30_000 });
  expect(app.posted).toHaveLength(3);
});
