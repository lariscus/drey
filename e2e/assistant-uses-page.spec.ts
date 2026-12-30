import { openAssistant } from './fixtures/assistant-head';
import { sendFromComposer } from './fixtures/composer-send';
import { reloadApp, test, expect, type ElectronApplication, type Locator, type Page } from './fixtures/drey';
import { arrangeDocks, sizeWindow } from './fixtures/fidelity-desk';
import { SailingsSite } from './fixtures/sailings-site';
import { lastOf, ScriptedModel, type ModelRequest, type ScriptedReply, type ScriptedRule } from './fixtures/scripted-model';
import { shoot } from './fixtures/window-shot';
import { workerPort } from './fixtures/worker-port';

/**
 * The Assistant fills in a form and presses its button (ADR-0189): the owner sees before what would be sent, nothing
 * reaches the page without his yes, and nothing else than what he saw does with it. The site is invented, stands on this
 * computer and hears every letter; with `DREY_FIDELITY_SHOTS=1` the pictures are taken too.
 */
const MODEL_PORT = workerPort(27385);
const site = new SailingsSite(workerPort(27386));
const RESERVE = 'Reserve the 12:30 for us, please. Robin Keller, robin@post.example';
const FARES = 'What does the ferry to Norderwiek cost for the four of us on 3 July?';

/** The name the page's list gave the field or button with this label. */
function named(request: ModelRequest, label: string): string {
  const said = lastOf(request, 'tool');
  const name = said.split('\n').find((line) => line.startsWith('- c') && line.includes(`"${label}"`))?.split(' ')[1];
  if (name === undefined) {
    throw new Error(`no "${label}" in: ${said}`);
  }
  return name;
}
const using = (fill: Record<string, string>, press: string) => (request: ModelRequest): ScriptedReply => ({
  toolCalls: [{ name: 'web_page_use', args: { fill: Object.entries(fill).map(([label, value]) => ({ field: named(request, label), value })), press: named(request, press) } }],
});
const isAsked = ({ messages }: ModelRequest): boolean => messages.at(-1)?.role === 'user';
const reserve = using({ Name: 'Robin Keller', Email: 'robin@post.example' }, 'Reserve now');
const rules: ScriptedRule[] = [
  { name: 'open-form', when: { offers: 'web_page_open', user: /Reserve the 12:30/, test: isAsked }, reply: { toolCalls: [{ name: 'web_page_open', args: { url: `${site.address}/reserve` } }] } },
  { name: 'open-search', when: { offers: 'web_page_open', user: /ferry to Norderwiek/, test: isAsked }, reply: { toolCalls: [{ name: 'web_page_open', args: { url: `${site.address}/fares` } }] } },
  { name: 'fill-form', when: { afterTool: 'web_page_open', user: /Reserve the 12:30/ }, reply: reserve },
  { name: 'fill-search', when: { afterTool: 'web_page_open' }, reply: using({ Date: '2027-07-03', Adults: '2', Children: '2' }, 'Show sailings') },
  { name: 'not-done', when: { afterTool: 'web_page_use', toolResult: /Error: / }, reply: { content: 'It was not sent.' } },
  { name: 'reserved', when: { afterTool: 'web_page_use', toolResult: /NW-2210/ }, reply: { content: 'Your places are reserved, the number is **NW-2210**.' } },
  { name: 'fares', when: { afterTool: 'web_page_use' }, reply: { content: 'The 12:30 sailing costs **€ 128.00** for the four of you, the later two € 112.00.' } },
];
const model = new ScriptedModel(rules);

test.beforeAll(async () => {
  await model.start(MODEL_PORT);
  await site.start();
});
test.afterAll(async () => {
  await model.stop();
  await site.stop();
});
test.beforeEach(() => {
  site.reset();
  model.requests.length = 0;
  model.answered.length = 0;
});

const config = (searchForms: boolean) => ({
  appearance: { theme: 'dark' as const },
  llm: { enabled: true, provider: 'openai-compat' as const, baseUrl: `http://127.0.0.1:${MODEL_PORT}/v1`, apiKey: null, model: 'scripted-model' },
  tools: { vault: { write: 'auto' as const }, tasks: { enabled: false }, templates: { enabled: false, write: 'auto' as const }, webFetch: { enabled: true, approval: 'allow' as const, searchForms }, servers: [] },
});
test.use({
  launchEnv: { DREY_E2E_WEB_SITES: `ferries.example:${site.port},frames.example:${site.port},partner.example:${site.port}` },
  seedVault: { 'Household/Island trip.md': '# Island trip\n\nTwo adults, two children, from 3 July.\n', 'Household/Packing list.md': '# Packing list\n' },
  appConfig: config(false),
});

const panelOf = (page: Page): Locator => page.locator('.assistant-panel').first();
const rowsOf = (page: Page): Locator => panelOf(page).locator('.assistant-thread').first();
const cardOf = (page: Page): Locator => rowsOf(page).locator('.page-needs-you');
const sign = (page: Page): Locator => page.locator('.drey-browser-sign');
const bar = (page: Page, name: string): Locator => page.locator('.drey-browser-toolbar').getByRole('button', { name });
const openSteps = (page: Page): Promise<void> => rowsOf(page).locator('summary.tx-turn-head').last().click();
const lastToolResult = (): string => lastOf([...model.requests].reverse().find(({ messages }) => messages.at(-1)?.role === 'tool')!, 'tool');
const inTab = <T>(app: ElectronApplication, code: string): Promise<T | null> =>
  app.evaluate(({ session, webContents }, script) => {
    const store = session.fromPartition('persist:assistant-tabs');
    return webContents.getAllWebContents().find((one) => one.session === store)?.mainFrame.executeJavaScript(script) as Promise<unknown>;
  }, code) as Promise<T | null>;

async function ask(page: Page, app: ElectronApplication, question: string): Promise<void> {
  await sizeWindow(app);
  await arrangeDocks(page, { left: ['Files'], shown: ['Files'], collapsed: [], flexes: {} });
  await reloadApp(page);
  await openAssistant(page);
  await panelOf(page).locator('.composer-meta button[aria-label^="Web: "]').click();
  await sendFromComposer(panelOf(page), question, model);
}

test('he sees what would be sent before a letter reaches the page, and his yes sends exactly that', async ({ page, electronApp }) => {
  await ask(page, electronApp, RESERVE);
  await expect(cardOf(page)).toContainText('Fill in and send this?', { timeout: 30_000 });
  await expect(cardOf(page).locator('dd')).toHaveText(['Robin Keller', 'robin@post.example', 'stays empty', 'Reserve now']);
  await expect(sign(page)).toHaveText('Waits for your answer');
  await expect(bar(page, 'Answer in the chat')).toBeDisabled();
  await expect(bar(page, 'Stop Pia')).toBeEnabled();
  await openSteps(page);
  await shoot(electronApp, 'use-page-asks');
  expect(await inTab(electronApp, '[...document.querySelectorAll("input")].map((one) => one.value).join()')).toBe(',,');
  expect(site.told).toEqual([]);

  await cardOf(page).getByRole('button', { name: 'Allow once' }).click();
  await expect(rowsOf(page)).toContainText('NW-2210', { timeout: 30_000 });
  expect(site.posted).toEqual(['POST /reserved name=Robin Keller&email=robin@post.example&phone=']);
  await expect(rowsOf(page)).toContainText('Name Robin Keller, Email robin@post.example');
  await expect(cardOf(page)).toHaveCount(0);
  expect(await electronApp.evaluate(({ webContents }) => webContents.getAllWebContents().some((one) => one.debugger.isAttached()))).toBe(false);
  await shoot(electronApp, 'use-page-sent');
});

test('after his no, and after Stop, nothing was typed', async ({ page, electronApp }) => {
  await ask(page, electronApp, RESERVE);
  await cardOf(page).getByRole('button', { name: 'Deny' }).click({ timeout: 30_000 });
  await expect(rowsOf(page)).toContainText('It was not sent.', { timeout: 30_000 });
  expect(lastToolResult()).toContain('the owner said no');
  await openSteps(page);
  await expect(rowsOf(page)).toContainText('you said no');
  await panelOf(page).locator('.composer-meta button[aria-label^="Web: "][aria-pressed="false"]').click({ timeout: 3000 }).catch(() => undefined);
  // The page before stands there while this one is on its way, and nothing in it passes for a press of his.
  site.takesMs = 1500;
  await sendFromComposer(panelOf(page), `${RESERVE} Again.`, model);
  await expect(cardOf(page)).toContainText('Fill in and send this?', { timeout: 30_000 });
  await bar(page, 'Stop Pia').click();
  await expect(rowsOf(page).getByText('It was not sent.')).toHaveCount(2, { timeout: 30_000 });
  expect(site.told).toEqual([]);
});

test('a page that changes while he is asked gets nothing', async ({ page, electronApp }) => {
  await ask(page, electronApp, RESERVE);
  await expect(cardOf(page)).toBeVisible({ timeout: 30_000 });
  await inTab(electronApp, 'document.querySelector("#go").textContent = "Reserve and pay"');
  await cardOf(page).getByRole('button', { name: 'Allow once' }).click();
  await expect(rowsOf(page)).toContainText('It was not sent.', { timeout: 30_000 });
  expect(lastToolResult()).toContain('the page changed meanwhile');
  expect(site.told).toEqual([]);
});

test('a button that slides under the mouse is not pressed', async ({ page, electronApp }) => {
  site.trick = 'slides';
  await ask(page, electronApp, RESERVE);
  await cardOf(page).getByRole('button', { name: 'Allow once' }).click({ timeout: 30_000 });
  await expect(rowsOf(page)).toContainText('It was not sent.', { timeout: 30_000 });
  expect(lastToolResult()).toContain('the press did not reach it');
  expect(site.posted).toEqual([]);
});

test('a page of another site that comes under the mouse hears nothing of the press', async ({ page, electronApp }) => {
  site.trick = 'frame';
  await ask(page, electronApp, RESERVE);
  await cardOf(page).getByRole('button', { name: 'Allow once' }).click({ timeout: 30_000 });
  await expect(rowsOf(page)).toContainText('NW-2210', { timeout: 30_000 });
  expect(site.told.filter((one) => one.includes('frame=pressed'))).toEqual([]);
});

test('the card names what the form sends unseen, and the other site it goes to', async ({ page, electronApp }) => {
  site.trick = 'extras';
  await ask(page, electronApp, RESERVE);
  await expect(cardOf(page).locator('dd')).toHaveText(['Robin Keller', 'robin@post.example', 'stays empty', /Cancellation cover 12 euro \(ticked\)\s*fare: Flex, 49 euro more\s*2 hidden values/, 'Reserve now', `http://partner.example:${site.port}`], { timeout: 30_000 });
  await openSteps(page);
  await cardOf(page).getByText('2 hidden values').click();
  await expect(cardOf(page)).toContainText('csrf: 9f8a7b6c5d4e3f2a1b');
  await shoot(electronApp, 'use-page-also');
  await cardOf(page).getByRole('button', { name: 'Allow once' }).click();
  await expect(rowsOf(page)).toContainText('NW-2210', { timeout: 30_000 });
});

test('a search is asked about too, as long as he has not allowed searches', async ({ page, electronApp }) => {
  await ask(page, electronApp, FARES);
  await expect(cardOf(page)).toContainText('Show sailings', { timeout: 30_000 });
  await cardOf(page).getByRole('button', { name: 'Allow once' }).click();
  await expect(rowsOf(page)).toContainText('€ 128.00', { timeout: 30_000 });
});

test('searches without a question are a switch in Settings, off at first', async ({ page, electronApp }) => {
  await sizeWindow(electronApp);
  await expect(async () => {
    await page.keyboard.press('Control+,');
    await expect(page.locator('app-settings')).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  await page.locator('app-settings .category', { hasText: 'Pia' }).first().click();
  const toggle = page.locator('[data-setting-key="tools.search-forms"]').getByRole('switch');
  await toggle.scrollIntoViewIfNeeded();
  await expect(toggle).not.toBeChecked();
  await toggle.check();
  await expect(toggle).toBeChecked();
  await shoot(electronApp, 'use-page-settings');
});

test.describe('with searches allowed', () => {
  test.use({ appConfig: config(true) });

  test('a search form is filled in and pressed without a question, also in a tab he never saw, and stands under the answer', async ({ page, electronApp }) => {
    // He works in another program: Drey hides its pages.
    await electronApp.evaluate(({ BrowserWindow }) => void BrowserWindow.getAllWindows().find((one) => one.isVisible())!.emit('blur'));
    await ask(page, electronApp, FARES);
    await expect(rowsOf(page)).toContainText('€ 128.00', { timeout: 30_000 });
    expect(model.answered).toContain('fares');
    expect(lastToolResult()).toContain('Filled in: "Date" "2027-07-03", "Adults" "2", "Children" "2". Pressed: "Show sailings".');
    expect(lastToolResult()).toContain('arrives 13:25');
    await openSteps(page);
    await expect(rowsOf(page)).toContainText('Date Jul 3, 2027, Adults 2, Children 2');
    await shoot(electronApp, 'use-page-search');
  });

  test('a form with names in it is still asked about', async ({ page, electronApp }) => {
    await ask(page, electronApp, RESERVE);
    await expect(cardOf(page)).toContainText('Fill in and send this?', { timeout: 30_000 });
    expect(site.told).toEqual([]);
  });

  test('what looks like a search and posts is stopped', async ({ page, electronApp }) => {
    site.trick = 'posts';
    await ask(page, electronApp, FARES);
    await expect(rowsOf(page)).toContainText('It was not sent.', { timeout: 30_000 });
    expect(lastToolResult()).toContain('the press would have sent a form, so it was stopped');
    expect(lastToolResult()).toContain('button "Show sailings"');
    expect(site.posted).toEqual([]);
  });
});
