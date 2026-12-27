import * as fs from 'node:fs';
import * as http from 'node:http';
import * as path from 'node:path';
import { openAssistant } from './fixtures/assistant-head';
import { sendFromComposer } from './fixtures/composer-send';
import { expect, reloadApp, test, type ElectronApplication, type Locator, type Page } from './fixtures/drey';
import { arrangeDocks, sizeWindow } from './fixtures/fidelity-desk';
import { harbourPng } from './fixtures/foreign-files';
import { ScriptedModel, type ScriptedRule } from './fixtures/scripted-model';
import { workerPort } from './fixtures/worker-port';

/**
 * A picture of a web page goes into a note when the owner has seen it and pressed *Insert* (ADR-0190). The site is
 * invented and stands on this computer. With `DREY_BOARD_OUT=<folder>` the pictures are written.
 */
const OUT = process.env['DREY_BOARD_OUT'] ?? '';
const MODEL_PORT = workerPort(27401);
const SITE_PORT = workerPort(27402);
const BASE = `http://127.0.0.1:${MODEL_PORT}/v1`;
const SITE = `http://fjord-pictures.example:${SITE_PORT}`;
const PAGE = `${SITE}/thisted`;
const PICTURE = `${SITE}/thisted-evening.png`;
const PLACE = 'taken at 56.95 N, 8.69 E';
const NOTE = 'Trips/Limfjord, the plan.md';
const TEXT = '# Limfjord, the plan\n\n## Monday\n\nTrain to Struer, then the small ferry. We arrive at about five.\n\n## Tuesday\n\nRound the island on foot, eleven kilometres.\n';
const HTML = `<!doctype html><html lang="en"><title>Thisted</title><body><h1>Thisted harbour</h1><p>${'The boats come in one after the other when the day ends. '.repeat(12)}</p><img src="/thisted-evening.png" alt="Thisted harbour in the evening"><footer>Photos: M. Holm. Licence: CC BY 4.0</footer></body></html>`;
const visited: string[] = [];
const site = http.createServer(({ url = '' }, response) => {
  visited.push(url);
  const picture = url === '/thisted-evening.png';
  response.writeHead(200, { 'content-type': picture ? 'image/png' : 'text/html' }).end(picture ? harbourPng(PLACE) : HTML);
});

const QUESTION = 'Put the evening photo of Thisted harbour from that page under Monday.';
const rules: ScriptedRule[] = [
  { name: 'title', when: { noTools: true }, reply: { content: 'Thisted harbour' } },
  { name: 'inserted', when: { afterTool: 'vault_insert_picture', toolResult: /pressed Insert/ }, reply: { content: 'The photo stands under Monday, with its source.' } },
  { name: 'left', when: { afterTool: 'vault_insert_picture' }, reply: { content: 'I left the note as it is.' } },
  { name: 'offer', when: { test: ({ messages }) => /The picture is shown to you[^]*data:image\/jpeg/.test(JSON.stringify(messages)) }, reply: { toolCalls: [{ name: 'vault_insert_picture', args: { path: NOTE, heading: 'Monday', page: PAGE, picture: PICTURE, caption: 'Thisted harbour in the evening', author: 'M. Holm', licence: 'CC BY 4.0' } }] } },
  { name: 'look', when: { afterTool: 'web_fetch' }, reply: { toolCalls: [{ name: 'web_picture', args: { page: PAGE, picture: PICTURE } }] } },
  { name: 'open', when: { user: /evening photo/, offers: 'web_picture' }, reply: { toolCalls: [{ name: 'web_fetch', args: { url: PAGE } }] } },
];
const model = new ScriptedModel(rules);
const config = (theme: 'dark' | 'light'): Record<string, unknown> => ({
  appearance: { theme },
  llm: { enabled: true, provider: 'openai-compat', baseUrl: BASE, apiKey: null, model: 'qwen3-8b:cloud' },
  tools: { vault: { write: 'auto' }, tasks: { enabled: false }, templates: { enabled: false, write: 'auto' }, webFetch: { enabled: true, approval: 'allow' }, webSearch: { enabled: false }, servers: [] },
});

test.beforeAll(async () => {
  await model.start(MODEL_PORT);
  await new Promise<void>((resolve) => site.listen(SITE_PORT, '127.0.0.1', resolve));
});
test.afterAll(async () => {
  await model.stop();
  site.closeAllConnections();
  await new Promise((resolve) => site.close(resolve));
});
test.use({ launchEnv: { DREY_E2E_WEB_SITES: `fjord-pictures.example:${SITE_PORT}` }, seedVault: { [NOTE]: TEXT }, appConfig: config('dark') });
test.afterEach(() => { if (OUT !== '') fs.writeFileSync(path.join(OUT, 'requests.json'), JSON.stringify(model.requests.map(({ messages }) => messages.at(-1)), null, 1)); });
test.beforeEach(({ userDataDir }) => {
  fs.writeFileSync(path.join(userDataDir, 'model-sight.json'), JSON.stringify({ [`openai-compat|${BASE}|qwen3-8b:cloud`]: { sees: true, at: Date.now() } }));
  visited.length = 0;
  model.requests.length = 0;
  model.answered.length = 0;
});

const panelOf = (page: Page): Locator => page.locator('.assistant-panel').first();

async function shot(page: Page, name: string): Promise<void> {
  if (OUT !== '') {
    await page.screenshot({ path: path.join(OUT, `${name}.png`) });
  }
}

/** Asks for the photo and waits for the card. */
async function offered(page: Page, app: ElectronApplication): Promise<Locator> {
  await sizeWindow(app);
  await arrangeDocks(page, { left: ['Files'], shown: ['Files'], collapsed: [], flexes: {} });
  await reloadApp(page);
  const tree = page.locator('app-dock[side="left"]');
  await tree.locator('.node', { hasText: 'Trips' }).first().click();
  await tree.locator('.node.file', { hasText: 'Limfjord, the plan' }).click();
  await openAssistant(page);
  await panelOf(page).locator('.composer-meta button[aria-label^="Web: "][aria-pressed="false"]').click({ timeout: 3000 }).catch(() => undefined);
  await sendFromComposer(panelOf(page), QUESTION, model);
  const card = panelOf(page).locator('.insert-picture');
  await expect(card).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => card.locator('img').evaluate((node) => (node as HTMLImageElement).naturalWidth)).toBe(1600);
  return card;
}

const noteIn = (vault: string): string => fs.readFileSync(path.join(vault, NOTE), 'utf8').replaceAll('\r\n', '\n');
const attachmentsOf = (vault: string): string[] => fs.readdirSync(path.join(vault, 'Trips')).includes('attachments') ? fs.readdirSync(path.join(vault, 'Trips', 'attachments')) : [];

test('a picture of a page stands in the note after his press, drawn anew, with where it is from', async ({ page, electronApp, vaultDir }) => {
  const card = await offered(page, electronApp);
  await expect(card.locator('dd')).toHaveText([`fjord-pictures.example:${SITE_PORT}/thisted`, 'M. Holm', 'CC BY 4.0, as the page says', 'Limfjord, the plan.md, Monday']);
  await shot(page, 'web-picture-card-dark');
  expect([noteIn(vaultDir), attachmentsOf(vaultDir)]).toEqual([TEXT, []]);
  await card.getByRole('button', { name: 'Insert' }).click();
  await expect(panelOf(page)).toContainText('The photo stands under Monday', { timeout: 30_000 });
  await expect(card).toHaveCount(0);
  const [file] = attachmentsOf(vaultDir);
  const bytes = fs.readFileSync(path.join(vaultDir, 'Trips', 'attachments', file!));
  expect([file!.endsWith('.png'), bytes.readUInt32BE(16), bytes.includes('56.95')]).toEqual([true, 1600, false]);
  await expect.poll(() => noteIn(vaultDir)).toContain(`about five.\n\n![Thisted harbour in the evening](attachments/${file!})\n\nThisted harbour in the evening. Photo: M. Holm, [fjord-pictures.example:${SITE_PORT}/thisted](${PAGE}), CC BY 4.0, fetched `);
  expect(visited).toEqual(['/thisted', '/thisted-evening.png']);
  await shot(page, 'web-picture-inserted-dark');
});

test.describe('in the light theme', () => {
  test.use({ appConfig: config('light') });

  test('Cancel leaves the note and the folder as they were', async ({ page, electronApp, vaultDir }) => {
    const card = await offered(page, electronApp);
    await shot(page, 'web-picture-card-light');
    await card.getByRole('button', { name: 'Cancel' }).click();
    await expect(panelOf(page)).toContainText('I left the note as it is.', { timeout: 30_000 });
    expect([noteIn(vaultDir), attachmentsOf(vaultDir)]).toEqual([TEXT, []]);
  });
});
