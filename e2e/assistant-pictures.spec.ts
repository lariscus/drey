import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { deflateSync } from 'node:zlib';
import type { ElectronApplication } from '@playwright/test';
import { openAssistant } from './fixtures/assistant-head';
import { expect, test, vaultDirOf, type Page } from './fixtures/drey';
import { sizeWindow } from './fixtures/fidelity-desk';
import { CAMERA, hugePng, japanesePdf, photo } from './fixtures/foreign-files';
import { FAXED_PAGE, scanPdf, writtenPage } from './fixtures/scan-pdf';
import { lastOf, ScriptedModel, type ModelRequest } from './fixtures/scripted-model';
import { workerPort } from './fixtures/worker-port';

/**
 * The Assistant looks at pictures in the built app: the picture is drawn anew in the window nobody sees, goes out with
 * the next round and stands under its step; to a model that sees none nothing is sent. With `DREY_BOARD_OUT=<folder>`
 * the pictures are written.
 */

const OUT = process.env['DREY_BOARD_OUT'] ?? '';
const PORT = workerPort(27856);
const BASE = `http://127.0.0.1:${PORT}/v1`;
const PHOTO = 'notes/trips/attachments/harbour-invoice.png';
const LEASE = 'papers/lease-1987.pdf';
/** Files nobody here made: a turned photo, a page in Japanese, one that names a table nobody has, a picture that unpacks to too much. */
const FOREIGN: Readonly<Record<string, Buffer>> = { 'papers/quay.jpg': photo(), 'papers/tide.pdf': japanesePdf('UniJIS-UCS2-H'), 'papers/odd.pdf': japanesePdf('UniJIS-NOBODY-H'), 'papers/chart.png': hugePng(8_800) };
const look = (path: string, args: object = {}): { readonly name: string; readonly args: Record<string, unknown> } => ({ name: 'vault_look', args: { path, ...args } });
const askedOf = (words: string) => (request: ModelRequest): boolean => JSON.stringify(request.messages).includes(words);

/** Every picture of the request, as the bytes that went out. */
const picturesIn = ({ messages }: ModelRequest): Buffer[] =>
  messages.flatMap(({ content }) => (Array.isArray(content) ? (content as { image_url?: { url: string } }[]) : [])).flatMap(({ image_url: image }) => (image === undefined ? [] : [Buffer.from(image.url.replace(/^data:image\/jpeg;base64,/, ''), 'base64')]));

const model = new ScriptedModel([
  { name: 'trial', when: { user: /four digits/ }, reply: { content: 'none' } },
  { name: 'title', when: { noTools: true, test: (request) => picturesIn(request).length === 0 }, reply: { content: 'Harbour' } },
  { name: 'seen', when: { afterTool: 'vault_look', toolResult: /cannot see pictures/ }, reply: { content: 'I could not read the invoice: it is a picture. The table is unchanged.' } },
  { name: 'told of the papers', when: { test: (request) => askedOf('papers from the others')(request) && picturesIn(request).length > 0 }, reply: { content: 'I could look at two of the four papers.' } },
  { name: 'look at the papers', when: { user: /papers from the others/, offers: 'vault_look' }, reply: { toolCalls: Object.keys(FOREIGN).map((path) => look(path)) } },
  { name: 'told of the whole lease', when: { test: (request) => askedOf('whole lease')(request) && /most one answer may/.test(lastOf(request, 'tool')) }, reply: { content: 'I have seen 16 pages.' } },
  { name: 'look at the whole lease', when: { offers: 'vault_look', test: askedOf('whole lease') }, reply: { toolCalls: [look(LEASE, { page_count: 3 }), look(LEASE, { start_page: 4, page_count: 4 }), look(LEASE, { start_page: 5 })] } },
  { name: 'told of the lease', when: { test: (request) => picturesIn(request).length > 1 }, reply: { content: 'On pages 1 to 4 there is a notice period of three months. I have not seen pages 5 to 19. Shall I look at the next four?' } },
  { name: 'look at the lease', when: { afterTool: 'vault_read', toolResult: /Look at the pages with vault_look/ }, reply: { toolCalls: [look(LEASE, { page_count: 4 })] } },
  { name: 'read the lease', when: { user: /lease/, offers: 'vault_look' }, reply: { toolCalls: [{ name: 'vault_read', args: { path: LEASE } }] } },
  { name: 'told', when: { test: (request) => picturesIn(request).length > 0 }, reply: { content: 'The harbour cost **105.90 euros** for four nights. I read this off the picture, so please compare it with the invoice.' } },
  { name: 'again', when: { user: /And without/ }, reply: { content: 'Without power it is 96.00 euros.' } },
  { name: 'letter', when: { afterTool: 'vault_look', toolResult: /is private/ }, reply: { content: 'I cannot look at this letter with the model that is chosen here.' } },
  { name: 'open letter', when: { user: /letter/, offers: 'vault_look' }, reply: { toolCalls: [look('Health/letter.png')] } },
  { name: 'look', when: { afterTool: 'vault_list', offers: 'vault_look' }, reply: { toolCalls: [look(PHOTO)] } },
  { name: 'find', when: { user: /harbour/, offers: 'vault_look' }, reply: { toolCalls: [{ name: 'vault_list', args: { glob: '**/*harbour-invoice.png' } }] } },
]);

/** A PNG of a page, 3000 points high, that says where it was made in a text of its own. */
function invoice(): Buffer {
  const [width, height] = [2100, 3000];
  const rows = Buffer.alloc((width + 1) * height, 0xf4);
  for (let y = 0; y < height; y++) {
    rows[y * (width + 1)] = 0;
    if (y % 300 > 240 && y > 300 && y < 1800) {
      rows.fill(0x30, y * (width + 1) + 200, y * (width + 1) + 1500);
    }
  }
  const chunk = (type: string, data: Buffer): Buffer => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const [length, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
    length.writeUInt32BE(data.length);
    sum.writeUInt32BE(crc(body));
    return Buffer.concat([length, body, sum]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head.set([8, 0, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', head), chunk('tEXt', Buffer.from('Comment\0taken at 56.95 N, 8.69 E')), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

function crc(bytes: Buffer): number {
  let sum = 0xffffffff;
  for (const byte of bytes) {
    sum ^= byte;
    for (let bit = 0; bit < 8; bit++) {
      sum = (sum >>> 1) ^ (sum & 1 ? 0xedb88320 : 0);
    }
  }
  return (sum ^ 0xffffffff) >>> 0;
}

const PNG = invoice();

const connected = (name: string): Record<string, unknown> => ({ llm: { enabled: true, provider: 'openai-compat', baseUrl: BASE, apiKey: null, model: name, mayReadPrivate: false } });
test.use({ seedVault: { 'notes/trips/costs.md': '# Limfjord, what it cost\n' }, appConfig: connected('qwen3-8b') });
test.beforeEach(async ({ vaultDir }) => {
  for (const file of [PHOTO, 'Health/letter.png']) {
    fs.mkdirSync(path.dirname(path.join(vaultDir, file)), { recursive: true });
    fs.writeFileSync(path.join(vaultDir, file), PNG);
  }
  fs.mkdirSync(path.join(vaultDir, 'papers'), { recursive: true });
  fs.writeFileSync(path.join(vaultDir, LEASE), scanPdf([writtenPage(14), FAXED_PAGE, ...Array.from({ length: 17 }, (_, index) => writtenPage(4 + index % 13))]));
  Object.entries(FOREIGN).forEach(([name, bytes]) => fs.writeFileSync(path.join(vaultDir, name), bytes));
  model.requests.length = 0;
  model.answered.length = 0;
  await model.start(PORT);
});
test.afterEach(() => model.stop());

async function shot(page: Page, name: string): Promise<void> {
  if (OUT !== '') {
    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
    for (const other of ['Search', 'Tasks', 'Outline']) {
      const hide = page.getByRole('button', { name: `Hide ${other}` });
      if (await hide.isVisible()) {
        await hide.click();
      }
    }
    await page.screenshot({ path: path.join(OUT, `${name}.png`) });
  }
}

async function ask(page: Page, words: string): Promise<void> {
  await page.locator('.assistant-panel .assistant-composer .composer-input .cm-content').first().click();
  await page.keyboard.type(words);
  await page.keyboard.press('Enter');
}

/** The lightness of one point of each picture. */
const pointOf = (app: ElectronApplication, jpegs: readonly Buffer[], x: number, y: number): Promise<number[]> =>
  app.evaluate(({ nativeImage }, [all, at]) => all.map((jpeg) => nativeImage.createFromBuffer(Buffer.from(jpeg, 'base64')).crop({ ...at, width: 1, height: 1 }).toBitmap()[0]!), [jpegs.map((jpeg) => jpeg.toString('base64')), { x, y }] as const);

test.describe('a model that sees', () => {
  // A hosted model by its name: what is known of one keeps over a restart.
  test.use({ appConfig: connected('qwen3-8b:cloud') });
  test.beforeEach(({ userDataDir }) => {
    fs.writeFileSync(path.join(userDataDir, 'model-sight.json'), JSON.stringify({ [`openai-compat|${BASE}|qwen3-8b:cloud`]: { sees: true, at: Date.now() } }));
  });

  test('gets the picture smaller and without what the file says of itself, once; it stands under its step', async ({ page, electronApp }) => {
    await sizeWindow(electronApp);
    await openAssistant(page);
    await ask(page, 'What did the harbour cost?');
    const thread = page.locator('.assistant-panel .assistant-thread').first();
    await expect(thread).toContainText('105.90 euros', { timeout: 30_000 });
    const [told] = model.answersOf('told');
    const [sent] = picturesIn(told!);
    expect(picturesIn(told!)).toHaveLength(1);
    expect(sent!.subarray(0, 2).toString('hex')).toBe('ffd8');
    expect(sent!.includes('56.95')).toBe(false);
    expect(lastOf(told!, 'tool')).toContain('at 1098 x 1568 pixels');

    await thread.locator('summary.tx-turn-head').last().click();
    const shown = thread.locator('.tx-shown-picture');
    await expect(shown).toHaveCount(1);
    await expect.poll(() => shown.evaluate((img: HTMLImageElement) => img.naturalHeight)).toBe(1568);
    // The address names the bytes, and nothing else is given out under it.
    expect(await shown.getAttribute('src')).toContain(`/looked/${createHash('sha256').update(sent!).digest('hex').slice(0, 32)}/`);
    await expect(thread.locator('.tx-step').first()).toContainText('Looked for');
    await expect(thread.locator('.tx-step').last()).toContainText(/Looked at\s*harbour-invoice\.png/);
    await shot(page, 'looked-at-a-picture');

    await ask(page, 'And without the power?');
    await expect(thread).toContainText('96.00 euros', { timeout: 30_000 });
    expect(picturesIn(model.answersOf('again')[0]!)).toEqual([]);
    expect(await electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().filter((one) => one.webContents.getURL().includes('picture-desk')).length)).toBe(0);
  });

  test('gets the pages of a scan as pictures, four at once', async ({ page, electronApp }) => {
    await sizeWindow(electronApp);
    await openAssistant(page);
    await ask(page, 'What is the notice period in the old lease?');
    const thread = page.locator('.assistant-panel .assistant-thread').first();
    await expect(thread).toContainText('Shall I look at the next four?', { timeout: 30_000 });
    const [told] = model.answersOf('told of the lease');
    expect(picturesIn(told!)).toHaveLength(4);
    expect(lastOf(told!, 'tool')).toContain('pages 1 to 4 of 19');

    await thread.locator('summary.tx-turn-head').last().click();
    await expect(thread.locator('.tx-step').first()).toContainText('lease-1987.pdf has no text');
    await expect(thread.locator('.tx-step').last()).toContainText(/Looked at\s*lease-1987\.pdf, pages 1 to 4 of 19/);
    // In a narrow panel the line goes on under its words, not under the icon.
    const lines = await thread.locator('.tx-step').last().evaluate((step: HTMLElement) => {
      step.style.width = '150px';
      const range = document.createRange();
      range.selectNodeContents(step.querySelector('.tx-said')!);
      const lefts = [...range.getClientRects()].map(({ left }) => Math.round(left));
      const icon = step.querySelector('.tx-step-icon')!.getBoundingClientRect().right;
      step.style.width = '';
      return { first: lefts[0]!, least: Math.min(...lefts), icon };
    });
    expect(lines.least).toBe(lines.first);
    expect(lines.least).toBeGreaterThan(lines.icon);
    const shown = thread.locator('.tx-shown-picture');
    await expect(shown).toHaveCount(4);
    await expect.poll(() => shown.evaluateAll((all) => all.map((img) => (img as HTMLImageElement).naturalHeight))).toEqual([1568, 1568, 1568, 1568]);
    // The faxed page is the first one in another packing: they differ at most where a line's edge falls between two points.
    const [ink, apart] = await electronApp.evaluate(({ nativeImage }, jpegs) => {
      const [first, faxed] = jpegs.map((jpeg) => nativeImage.createFromBuffer(Buffer.from(jpeg, 'base64')).toBitmap());
      let [black, other] = [0, 0];
      for (let at = 0; at < first!.length; at += 4) {
        black += first![at]! < 128 ? 1 : 0;
        other += first![at]! < 128 === faxed![at]! < 128 ? 0 : 1;
      }
      return [black, other] as const;
    }, picturesIn(told!).slice(0, 2).map((jpeg) => jpeg.toString('base64')));
    expect(ink).toBeGreaterThan(100_000);
    expect(apart / ink).toBeLessThan(0.05);
    await shot(page, 'looked-at-a-scan');
  });

  test('is shown four pictures in a round and sixteen in an answer', async ({ page }) => {
    await openAssistant(page);
    await ask(page, 'Read me the whole lease.');
    await expect(page.locator('.assistant-panel .assistant-thread').first()).toContainText('I have seen 16 pages.', { timeout: 60_000 });
    expect(model.answersOf('look at the whole lease').map((request) => picturesIn(request).length)).toEqual([0, 4, 8, 12]);
    const [told] = model.answersOf('told of the whole lease');
    expect(picturesIn(told!)).toHaveLength(16);
    const answers = told!.messages.filter(({ role }) => role === 'tool').map(({ content }) => String(content));
    expect(answers.slice(0, 3)).toEqual([expect.stringContaining('pages 1 to 3 of 19'), expect.stringContaining('page 4 of 19'), expect.stringContaining('this round already shows you 4 pictures')]);
  });

  test('gets papers of others upright and whole, or is told why not', async ({ page, electronApp }) => {
    await openAssistant(page);
    await ask(page, 'What is in the papers from the others?');
    await expect(page.locator('.assistant-panel .assistant-thread').first()).toContainText('two of the four papers', { timeout: 60_000 });
    const [told] = model.answersOf('told of the papers');
    const [quay, tide] = picturesIn(told!);
    expect(picturesIn(told!)).toHaveLength(2);
    expect(quay!.includes(CAMERA)).toBe(false);
    expect([...(await pointOf(electronApp, [quay!], 16, 16)), ...(await pointOf(electronApp, [quay!], 16, 48))].map((grey) => grey > 128)).toEqual([false, true]);
    const ink = await electronApp.evaluate(({ nativeImage }, jpeg) => nativeImage.createFromBuffer(Buffer.from(jpeg, 'base64')).crop({ x: 111, y: 130, width: 360, height: 140 }).toBitmap().filter((value, at) => at % 4 === 0 && value < 128).length, tide!.toString('base64'));
    expect(ink).toBeGreaterThan(2_000);
    const answers = told!.messages.filter(({ role }) => role === 'tool').map(({ content }) => String(content));
    expect(answers[0]).toContain('at 32 x 64 pixels');
    expect(answers.slice(2)).toEqual(['Error: papers/odd.pdf, page 1, could not be shown: a font, a table of characters or a picture on it could not be drawn.', 'Error: papers/chart.png could not be shown: it is too large.']);
  });
});

test('a model that reads the digits wrong gets nothing, and the box leads to another one', async ({ page, electronApp, userDataDir }) => {
  await sizeWindow(electronApp);
  await openAssistant(page);
  await ask(page, 'What did the harbour cost?');
  const thread = page.locator('.assistant-panel .assistant-thread').first();
  await expect(thread.locator('.not-sent')).toContainText('qwen3-8b cannot see pictures. harbour-invoice.png was not sent.', { timeout: 30_000 });
  const trials = model.answersOf('trial');
  expect(trials).toHaveLength(2);
  expect(JSON.stringify(trials[0]!.messages)).not.toMatch(/harbour|Limfjord/);
  expect(model.requests.filter((request) => picturesIn(request).length > 0)).toEqual(trials);
  if (OUT !== '') {
    fs.writeFileSync(path.join(OUT, 'trial.jpg'), picturesIn(trials[0]!)[0]!);
  }
  expect(JSON.parse(fs.readFileSync(path.join(userDataDir, 'model-sight.json'), 'utf8'))).toMatchObject({ [`openai-compat|${BASE}|qwen3-8b`]: { sees: false } });
  await shot(page, 'cannot-look');
  await thread.getByRole('button', { name: 'Choose another model' }).click();
  await expect(page.locator('.assistant-model-menu')).toBeVisible();
  await shot(page, 'cannot-look-menu');
});

/** The vault as a workspace that says which folder is private, there before Drey starts. */
const inWorkspace = test.extend({
  userDataDir: async ({ userDataDir }, use, testInfo) => {
    const mainFolder = vaultDirOf(testInfo);
    fs.mkdirSync(path.join(mainFolder, '.drey'), { recursive: true });
    fs.writeFileSync(path.join(mainFolder, '.drey', 'workspace.md'), '---\nid: notes\nname: Notes\npia:\n  folders:\n    main/Health: private\n---\n');
    const file = { version: 2, newWorkspacesIn: path.dirname(mainFolder), workspaces: [{ id: 'notes', name: 'Notes', mainFolder, definitionIn: 'main', paths: {} }], activeWorkspaceId: 'notes', ids: {} };
    fs.writeFileSync(path.join(userDataDir, 'workspace-config.json'), JSON.stringify(file));
    await use(userDataDir);
  },
});

inWorkspace.describe('a private folder', () => {
  inWorkspace.use({ seedVault: null });

  inWorkspace('sends no picture to a model without that right, and asks it nothing', async ({ page, electronApp }) => {
    await sizeWindow(electronApp);
    await openAssistant(page);
    await ask(page, 'What does the letter from the clinic say?');
    const thread = page.locator('.assistant-panel .assistant-thread').first();
    await expect(thread.locator('.not-sent')).toHaveText('Health/letter.png lies in a private folder, and this model may not read private folders. It was not sent.', { timeout: 30_000 });
    expect(model.requests.filter((request) => picturesIn(request).length > 0)).toEqual([]);
    await shot(page, 'private-not-sent');
  });
});
