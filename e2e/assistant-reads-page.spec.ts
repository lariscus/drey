import * as fs from 'node:fs';
import * as http from 'node:http';
import * as path from 'node:path';
import { openAssistant } from './fixtures/assistant-head';
import { sendFromComposer } from './fixtures/composer-send';
import { reloadApp, test, expect, type ElectronApplication, type Locator, type Page } from './fixtures/drey';
import { FerrySite } from './fixtures/ferry-site';
import { arrangeDocks, OUT, sizeWindow } from './fixtures/fidelity-desk';
import { lastOf, ScriptedModel, type ScriptedRule } from './fixtures/scripted-model';
import { workerPort } from './fixtures/worker-port';

/**
 * The Assistant reads a page that has no text without its scripts (ADR-0177): in a tab of its own, with a sign, with
 * the owner where the page asks for a person, and with a way to stop it. The site is invented and stands on this
 * computer; with `DREY_FIDELITY_SHOTS=1` the pictures are taken too.
 */
const MODEL_PORT = workerPort(27367);
const SEARCH_PORT = workerPort(27368);
const site = new FerrySite(workerPort(27369));
const QUESTION = 'What does the ferry to Norderwiek cost for the four of us on 3 July?';
const ANSWER = 'For two adults and two children the crossing costs **112 euros** one way.\n\nThe fares are 38 euros for an adult and 18 euros for a child between 4 and 14.';
const SKIPPED = 'I did not read the fares, so I cannot name a price.';

const rules: ScriptedRule[] = [
  { name: 'search', when: { offers: 'web_search', user: /ferry to Norderwiek/, test: ({ messages }) => messages.at(-1)?.role === 'user' }, reply: { toolCalls: [{ name: 'web_search', args: { query: 'ferry Süderhafen Norderwiek fares' } }] } },
  { name: 'fetch', when: { afterTool: 'web_search' }, reply: { toolCalls: [{ name: 'web_fetch', args: { url: site.address } }] } },
  { name: 'unread', when: { afterTool: 'web_fetch', toolResult: /^Error: / }, reply: { content: SKIPPED } },
  { name: 'read', when: { afterTool: 'web_fetch' }, reply: { content: ANSWER } },
];
const model = new ScriptedModel(rules);
const search = http.createServer((_request, response) =>
  response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ results: [{ title: 'Norderwiek Ferries: fares', url: site.address, content: 'Fares by date.' }] })),
);

test.beforeAll(async () => {
  await model.start(MODEL_PORT);
  await site.start();
  await new Promise<void>((resolve) => search.listen(SEARCH_PORT, '127.0.0.1', resolve));
});
test.afterAll(async () => {
  await model.stop();
  await site.stop();
  await new Promise((resolve) => search.close(resolve));
});
test.beforeEach(() => {
  site.reset();
  model.script(rules);
  model.requests.length = 0;
  model.answered.length = 0;
});

test.use({
  launchEnv: { DREY_E2E_WEB_SITES: `ferries.example:${site.port}` },
  seedVault: { 'Household/Island trip.md': '# Island trip\n\nTwo adults, two children, from 3 July.\n', 'Household/Packing list.md': '# Packing list\n' },
  appConfig: {
    appearance: { theme: 'dark' },
    llm: { enabled: true, provider: 'openai-compat', baseUrl: `http://127.0.0.1:${MODEL_PORT}/v1`, apiKey: null, model: 'scripted-model' },
    tools: {
      vault: { write: 'auto' },
      tasks: { enabled: false },
      templates: { enabled: false, write: 'auto' },
      webFetch: { enabled: true, approval: 'allow' },
      webSearch: { enabled: true, provider: 'searxng', apiKey: '', baseUrl: `http://127.0.0.1:${SEARCH_PORT}`, approval: 'allow' },
      servers: [],
    },
  },
});

const panelOf = (page: Page): Locator => page.locator('.assistant-panel').first();
const rowsOf = (page: Page): Locator => panelOf(page).locator('.assistant-thread').first();
const sign = (page: Page): Locator => page.locator('.drey-browser-sign');
const bar = (page: Page, name: string): Locator => page.locator('.drey-browser-toolbar').getByRole('button', { name });
/** Opens the steps of the last answer, which stand in one line. */
const openSteps = (page: Page): Promise<void> => rowsOf(page).locator('summary.tx-turn-head').last().click();
/** What the model got of the page at last. The request for the chat's title comes later. */
const lastToolResult = (): string => lastOf([...model.requests].reverse().find(({ messages }) => messages.at(-1)?.role === 'tool')!, 'tool');

/** Names are answered inside the test, and the frame of the check comes from here: nobody outside is asked. */
async function keepInside(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ session }) => {
    const names = process.getBuiltinModule('node:dns/promises') as unknown as { lookup: (host: string) => Promise<unknown> };
    names.lookup = (host) =>
      host === 'challenges.cloudflare.com' ? Promise.resolve([{ address: '192.0.2.1', family: 4 }]) : Promise.reject(new Error(`getaddrinfo ENOTFOUND ${host}`));
    session.fromPartition('persist:assistant-tabs').protocol.handle('https', () => new Response('<body style="margin:0;font:14px system-ui;padding:22px;background:#fafafa">Checking ...', { headers: { 'content-type': 'text/html' } }));
  });
}

/** What the page of the Assistant's tab says to a script, also while it loads; null without such a tab. */
const inTab = <T>(app: ElectronApplication, code: string): Promise<T | null> =>
  app.evaluate(({ session, webContents }, script) => {
    const store = session.fromPartition('persist:assistant-tabs');
    return webContents.getAllWebContents().find((one) => one.session === store)?.mainFrame.executeJavaScript(script) as Promise<unknown>;
  }, code) as Promise<T | null>;

async function press(app: ElectronApplication, selector: string): Promise<void> {
  const at = (await inTab<{ x: number; y: number }>(app, `(() => { const { x, y, width, height } = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: Math.round(x + width / 2), y: Math.round(y + height / 2) }; })()`))!;
  await app.evaluate(({ session, webContents }, place) => {
    const store = session.fromPartition('persist:assistant-tabs');
    const contents = webContents.getAllWebContents().find((one) => one.session === store)!;
    (['mouseMove', 'mouseDown', 'mouseUp'] as const).forEach((type) => contents.sendInputEvent({ type, ...place, button: 'left', clickCount: 1 }));
  }, at);
}

/** The window as it is on the screen, with the web page, which Playwright does not see. */
async function shoot(app: ElectronApplication, name: string): Promise<void> {
  if (process.env['DREY_FIDELITY_SHOTS'] !== '1') {
    return;
  }
  await app.evaluate(async ({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows().find((one) => one.isVisible())!;
    win.focus();
    win.emit('focus');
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

/** In a pane under 560 px the sign is its icon alone, and says the rest in its tooltip. Which panel a small window folds is another matter. */
async function narrow(page: Page, app: ElectronApplication, says: string, name: string): Promise<void> {
  const pane = page.locator('.drey-browser').filter({ visible: true });
  await pane.evaluate((one) => (one.style.maxWidth = '480px'));
  await expect(sign(page).locator('span')).toBeHidden();
  await expect(sign(page)).toHaveAttribute('title', says);
  await shoot(app, name);
  await pane.evaluate((one) => (one.style.maxWidth = ''));
  await expect(sign(page).locator('span')).toBeVisible();
}

async function askForTheFare(page: Page, app: ElectronApplication): Promise<void> {
  await sizeWindow(app);
  await arrangeDocks(page, { left: ['Files'], shown: ['Files'], collapsed: [], flexes: {} });
  await reloadApp(page);
  await keepInside(app);
  await openAssistant(page);
  await panelOf(page).locator('.composer-meta button[aria-label^="Web: "]').click();
  await sendFromComposer(panelOf(page), QUESTION, model);
}

const chatNotes = (vaultDir: string): string =>
  fs.readdirSync(path.join(vaultDir, 'chats'), { recursive: true, encoding: 'utf8' }).filter((file) => file.endsWith('.md')).map((file) => fs.readFileSync(path.join(vaultDir, 'chats', file), 'utf8')).join('\n');

test('a page without text is read in a tab, with a sign, and named under the answer', async ({ page, electronApp, vaultDir }) => {
  site.holds = true;
  await askForTheFare(page, electronApp);

  await expect(sign(page)).toHaveText('Assistant is reading');
  await expect(page.locator('.favicon[data-tone="working"]').filter({ visible: true })).toHaveCount(1);
  await expect(bar(page, 'Stop the Assistant')).toBeEnabled();
  await expect(bar(page, 'Back')).toBeDisabled();
  // The tab came to the front, and the message field kept the keyboard.
  await expect(panelOf(page).locator('.composer-input .cm-content')).toBeFocused();
  await openSteps(page);
  await expect(rowsOf(page)).toContainText('no text without scripts');
  await expect(rowsOf(page)).toContainText('Opened in a tab');
  await shoot(electronApp, 'read-in-tab-reading');
  site.letGo();

  await expect(rowsOf(page)).toContainText('112 euros', { timeout: 30_000 });
  await expect(sign(page)).toHaveText('Read by the Assistant');
  await expect(bar(page, 'Back')).toBeDisabled();
  await expect(rowsOf(page)).toContainText(/Norderwiek Ferries · read /);
  expect(lastToolResult()).toContain('Child, 4 to 14 years');
  expect(lastToolResult()).not.toContain('<td>');
  await expect.poll(() => chatNotes(vaultDir)).toContain('"state":"read"');
  // Nothing of Drey stays attached to the page.
  expect(await electronApp.evaluate(({ webContents }) => webContents.getAllWebContents().some((one) => one.debugger.isAttached()))).toBe(false);
  await shoot(electronApp, 'read-in-tab-done');
  await narrow(page, electronApp, 'Read by the Assistant', 'read-in-tab-done-narrow');
});

test('a page that asks for a person waits for the owner and goes on when he says so', async ({ page, electronApp }) => {
  site.asks = true;
  await askForTheFare(page, electronApp);

  const card = rowsOf(page).locator('.page-needs-you');
  await expect(card).toContainText('This page needs you', { timeout: 30_000 });
  await expect(card).toContainText('It asks whether you are a person.');
  await openSteps(page);
  await expect(rowsOf(page)).toContainText('asks for a check');
  await expect(sign(page)).toHaveText('This page needs you');
  await expect(bar(page, 'Done, let the Assistant continue')).toBeEnabled();
  expect(await electronApp.evaluate(({ webContents }) => webContents.getAllWebContents().some((one) => one.debugger.isAttached()))).toBe(false);
  await shoot(electronApp, 'read-in-tab-needs-you');
  await narrow(page, electronApp, 'This page needs you', 'read-in-tab-needs-you-narrow');

  // He does it in the page, and nothing goes on by itself.
  await press(electronApp, 'button');
  await expect.poll(() => inTab(electronApp, 'document.title')).toBe('Norderwiek Ferries');
  expect(site.asked).toContain('/confirmed visitor=assistant');
  await expect(card).toBeVisible();
  expect(model.answered).not.toContain('read');

  await card.getByRole('button', { name: 'Continue' }).click();
  await expect(rowsOf(page)).toContainText('112 euros', { timeout: 30_000 });
  await expect(card).toHaveCount(0);
  expect(lastToolResult()).toContain('Child, 4 to 14 years');

  // What he did there may have been a sign-in: the next chat asks before it uses the site.
  site.asked.length = 0;
  await page.locator('.chat-new').filter({ visible: true }).click();
  await panelOf(page).locator('.composer-meta button[aria-label^="Web: "][aria-pressed="false"]').click({ timeout: 3000 }).catch(() => undefined);
  await sendFromComposer(panelOf(page), QUESTION, model);
  await expect(card).toContainText('May the Assistant use this site?', { timeout: 30_000 });
  await shoot(electronApp, 'read-in-tab-signed-in');
  expect(site.asked.filter((one) => one.includes('visitor='))).toEqual([]);
  await card.getByRole('button', { name: 'Continue' }).click();
  await expect(rowsOf(page)).toContainText('112 euros', { timeout: 30_000 });
});

test('he goes on without a page, and stops the reading of one', async ({ page, electronApp }) => {
  site.asks = true;
  await askForTheFare(page, electronApp);
  await rowsOf(page).locator('.page-needs-you').getByRole('button', { name: 'Go on without it' }).click({ timeout: 30_000 });
  await expect(rowsOf(page)).toContainText(SKIPPED, { timeout: 30_000 });
  await openSteps(page);
  await expect(rowsOf(page)).toContainText('left out');
  expect(lastToolResult()).toContain('the owner went on without this page');
  await expect(sign(page)).toHaveText('Read by the Assistant');

  site.asks = false;
  site.holds = true;
  model.requests.length = 0;
  await panelOf(page).locator('.composer-meta button[aria-label^="Web: "][aria-pressed="false"]').click({ timeout: 3000 }).catch(() => undefined);
  await sendFromComposer(panelOf(page), `${QUESTION} Please look again.`, model);
  await expect(sign(page)).toHaveText('Assistant is reading', { timeout: 30_000 });
  await bar(page, 'Stop the Assistant').click();
  await expect(rowsOf(page).getByText(SKIPPED)).toHaveCount(2, { timeout: 30_000 });
  expect(lastToolResult()).toContain('the owner stopped the reading of this page');
});

test('a click of his in the page while the Assistant reads takes the page over', async ({ page, electronApp }) => {
  site.holds = true;
  await askForTheFare(page, electronApp);
  await expect(sign(page)).toHaveText('Assistant is reading');
  await expect.poll(() => inTab(electronApp, 'document.querySelector("h1")?.textContent')).toBe('Fares');
  await press(electronApp, 'h1');
  await expect(rowsOf(page).locator('.page-needs-you')).toContainText('You are using it yourself.');
  site.letGo();
  await bar(page, 'Done, let the Assistant continue').click();
  await expect(rowsOf(page)).toContainText('112 euros', { timeout: 30_000 });
});
