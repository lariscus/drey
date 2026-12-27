import * as fs from 'node:fs';
import * as path from 'node:path';
import { deflateSync } from 'node:zlib';
import { openAssistant } from './fixtures/assistant-head';
import { expect, test, vaultDirOf, type Page } from './fixtures/drey';
import { sizeWindow } from './fixtures/fidelity-desk';
import { FAXED_BLACK, scanPdf, writtenPage } from './fixtures/scan-pdf';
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

/** Every picture of the request, as the bytes that went out. */
const picturesIn = ({ messages }: ModelRequest): Buffer[] =>
  messages.flatMap(({ content }) => (Array.isArray(content) ? (content as { image_url?: { url: string } }[]) : [])).flatMap(({ image_url: image }) => (image === undefined ? [] : [Buffer.from(image.url.replace(/^data:image\/jpeg;base64,/, ''), 'base64')]));

const model = new ScriptedModel([
  { name: 'trial', when: { user: /four digits/ }, reply: { content: 'none' } },
  { name: 'title', when: { noTools: true, test: (request) => picturesIn(request).length === 0 }, reply: { content: 'Harbour' } },
  { name: 'seen', when: { afterTool: 'vault_look', toolResult: /cannot see pictures/ }, reply: { content: 'I could not read the invoice: it is a picture. The table is unchanged.' } },
  { name: 'told of the lease', when: { test: (request) => picturesIn(request).length > 1 }, reply: { content: 'On pages 1 to 4 there is a notice period of three months. I have not seen pages 5 to 19. Shall I look at the next four?' } },
  { name: 'look at the lease', when: { afterTool: 'vault_read', toolResult: /Look at the pages with vault_look/ }, reply: { toolCalls: [{ name: 'vault_look', args: { path: LEASE, page_count: 4 } }] } },
  { name: 'read the lease', when: { user: /lease/, offers: 'vault_look' }, reply: { toolCalls: [{ name: 'vault_read', args: { path: LEASE } }] } },
  { name: 'told', when: { test: (request) => picturesIn(request).length > 0 }, reply: { content: 'The harbour cost **105.90 euros** for four nights. I read this off the picture, so please compare it with the invoice.' } },
  { name: 'again', when: { user: /And without/ }, reply: { content: 'Without power it is 96.00 euros.' } },
  { name: 'letter', when: { afterTool: 'vault_look', toolResult: /is private/ }, reply: { content: 'I cannot look at this letter with the model that is chosen here.' } },
  { name: 'open letter', when: { user: /letter/, offers: 'vault_look' }, reply: { toolCalls: [{ name: 'vault_look', args: { path: 'Health/letter.png' } }] } },
  { name: 'look', when: { afterTool: 'vault_list', offers: 'vault_look' }, reply: { toolCalls: [{ name: 'vault_look', args: { path: PHOTO } }] } },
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

test.use({
  seedVault: { 'notes/trips/costs.md': '# Limfjord, what it cost\n' },
  appConfig: { llm: { enabled: true, provider: 'openai-compat', baseUrl: BASE, apiKey: null, model: 'qwen3-8b', mayReadPrivate: false } },
});
test.beforeEach(async ({ vaultDir }) => {
  for (const file of [PHOTO, 'Health/letter.png']) {
    fs.mkdirSync(path.dirname(path.join(vaultDir, file)), { recursive: true });
    fs.writeFileSync(path.join(vaultDir, file), PNG);
  }
  fs.mkdirSync(path.join(vaultDir, 'papers'), { recursive: true });
  fs.writeFileSync(path.join(vaultDir, LEASE), scanPdf([writtenPage(14), FAXED_BLACK, ...Array.from({ length: 17 }, (_, index) => writtenPage(4 + index % 13))]));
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

test.describe('a model that sees', () => {
  test.beforeEach(({ userDataDir }) => {
    fs.writeFileSync(path.join(userDataDir, 'model-sight.json'), JSON.stringify({ [`openai-compat|${BASE}|qwen3-8b`]: { sees: true, at: Date.now() } }));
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
    const same = await shown.evaluate(async (img: HTMLImageElement) => (await (await fetch(img.src)).arrayBuffer()).byteLength).catch(() => null);
    expect([sent!.length, null]).toContain(same);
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
    const shown = thread.locator('.tx-shown-picture');
    await expect(shown).toHaveCount(4);
    await expect.poll(() => shown.evaluateAll((all) => all.map((img) => (img as HTMLImageElement).naturalHeight))).toEqual([1568, 1568, 1568, 1568]);
    // The faxed page is black only where its decoder ran.
    const middle = await electronApp.evaluate(({ nativeImage }, jpegs) => jpegs.map((jpeg) => nativeImage.createFromBuffer(Buffer.from(jpeg, 'base64')).crop({ x: 500, y: 1500, width: 1, height: 1 }).toBitmap()[0]!), picturesIn(told!).map((jpeg) => jpeg.toString('base64')));
    expect(middle.map((grey) => grey > 128)).toEqual([true, false, true, true]);
    await shot(page, 'looked-at-a-scan');
  });
});

test('a model that reads the digits wrong gets nothing, and the box leads to another one', async ({ page, electronApp, userDataDir }) => {
  await sizeWindow(electronApp);
  await openAssistant(page);
  await ask(page, 'What did the harbour cost?');
  const thread = page.locator('.assistant-panel .assistant-thread').first();
  await expect(thread.locator('.not-sent')).toContainText('qwen3-8b cannot see pictures. harbour-invoice.png was not sent.', { timeout: 30_000 });
  const trials = model.answersOf('trial');
  expect(trials).toHaveLength(1);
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
