import * as fs from 'node:fs';
import * as http from 'node:http';
import * as path from 'node:path';
import { test, expect, type ElectronApplication, type Page } from './fixtures/drey';
import { workerPort } from './fixtures/worker-port';
import { processAlive } from '../plugins/terminal/main/process-list';
import { writeFakeModel } from '../test-support/fake-speech';

/**
 * Answers read aloud, over the real window, a fake speech program (Node with a script in the model's folder) and a
 * model whose answer the spec writes word by word. The launch is muted; what would sound is recorded.
 */
const PORT = workerPort(27391);

test.use({
  seedVault: { 'notiz.md': '# Note\n' },
  launchArgs: ['--mute-audio'],
  // What Drey installs lies with the machine: this one has nothing of it.
  launchEnv: async ({}, use, testInfo) => use({ LOCALAPPDATA: testInfo.outputPath('local'), XDG_DATA_HOME: testInfo.outputPath('local') }),
  appConfig: {
    llm: { enabled: true, provider: 'openai-compat', baseUrl: `http://127.0.0.1:${PORT}/v1`, apiKey: null, model: 'mock-model' },
    plugins: { disabled: ['sample'], enabled: ['voice'] },
  },
});

/** The stream of the answer that is written now. */
let answer: http.ServerResponse | null = null;
const write = (content: string): void => void answer!.write(`data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`);
const finish = (): void => void answer!.end('data: [DONE]\n\n');

const server = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (chunk: Buffer) => (raw += chunk.toString()));
  req.on('end', () => {
    if (raw.includes('"stream":true')) {
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.flushHeaders();
      answer = res;
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(req.method === 'GET' ? { data: [{ id: 'mock-model' }] } : { choices: [{ message: { content: 'Title' } }] }));
  });
});
test.beforeAll(() => new Promise<void>((resolve, reject) => void server.once('error', reject).listen(PORT, '127.0.0.1', resolve)));
test.afterAll(() => {
  server.closeAllConnections();
  return new Promise<void>((resolve) => void server.close(() => resolve()));
});

/** The next open dialog answers `place`. */
const pick = (app: ElectronApplication, place: string): Promise<void> =>
  app.evaluate(({ dialog }, chosen) => {
    dialog.showOpenDialog = (() => Promise.resolve({ canceled: false, filePaths: [chosen] })) as typeof dialog.showOpenDialog;
  }, place);

interface Heard {
  voiceStarts: number;
  voiceStops: number;
}

const recordSound = (page: Page): Promise<void> =>
  page.evaluate(() => {
    const heard = ((window as unknown as { heard: Heard }).heard = { voiceStarts: 0, voiceStops: 0 });
    const node = AudioBufferSourceNode.prototype;
    const { start, stop } = node;
    node.start = function (this: AudioBufferSourceNode, ...args) {
      heard.voiceStarts += 1;
      return start.apply(this, args);
    };
    node.stop = function (this: AudioBufferSourceNode, ...args) {
      heard.voiceStops += 1;
      return stop.apply(this, args);
    };
  });
const heard = (page: Page): Promise<Heard> => page.evaluate(() => (window as unknown as { heard: Heard }).heard);

async function ask(page: Page, question: string): Promise<void> {
  answer = null;
  await page.locator('.assistant-panel .assistant-composer .cm-content').click();
  await page.keyboard.type(question);
  await page.keyboard.press('Enter');
  await expect.poll(() => answer !== null).toBe(true);
}

test('an answer is read sentence by sentence, a new message stops it, and the plugin leaves nothing', async ({ page, electronApp }, testInfo) => {
  const model = testInfo.outputPath('model');
  await writeFakeModel(model);
  const texts = (): string[] => {
    const file = path.join(model, 'calls.jsonl');
    const lines = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim().split('\n') : [];
    return lines.map((line) => (JSON.parse(line) as { text: string }).text);
  };
  /** The fake programs that still run: each sentence is a process that says its id. */
  const running = (): number[] => {
    const lines = fs.readFileSync(path.join(model, 'calls.jsonl'), 'utf8').trim().split('\n');
    return lines.map((line) => (JSON.parse(line) as { pid: number }).pid).filter((pid) => processAlive(pid));
  };
  await recordSound(page);
  const strip = page.locator('app-dock[side="right"] app-dock-strip button[data-widget="assistant"]');
  if ((await strip.getAttribute('aria-pressed')) !== 'true') {
    await strip.click();
  }
  const button = page.locator('.assistant-panel .voice-button');

  await test.step('grey with the reason, and it leads to the settings', async () => {
    await expect(button).toHaveAttribute('data-voice', 'missing');
    await expect(button).toHaveAttribute('title', /No voice is installed/);
    await button.click();
    await page.locator('.voice-fold').click();
    const row = (key: string) => page.locator(`[data-setting-key="voice.${key}"]`);
    await expect(page.locator('.voice-fault')).toHaveCount(0);
    await pick(electronApp, model);
    await row('model').getByRole('button', { name: 'Choose…' }).click();
    await expect(row('model').locator('input')).toHaveValue(model);
    await expect(page.locator('.voice-fault')).toHaveText('No speech program is chosen.');
    await pick(electronApp, process.execPath);
    await row('program').getByRole('button', { name: 'Choose…' }).click();
    await expect(page.locator('.voice-fault')).toHaveCount(0);
    await expect(row('own').locator('select')).toHaveValue('all');
    await page.keyboard.press('Escape');
  });

  await test.step('sentences in order, while the answer is written', async () => {
    await expect(button).toHaveAttribute('data-voice', 'off');
    await expect(button).toHaveAttribute('title', 'Read answers aloud');
    const place = await button.boundingBox();
    await button.click();
    await expect(button).toHaveAttribute('data-voice', 'on');
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    await ask(page, 'Lies vor');
    write('Der erste Satz ist da. Der zweite');
    await expect.poll(texts).toEqual(['Der erste Satz ist da.']);
    await expect(button).toHaveAttribute('title', 'Stop reading');
    expect(await button.boundingBox()).toEqual(place);
    write(' Satz ist auch da.\n\n```\nnpm test\n```\n\nUnd hang bleibt offen. Danach');
    await expect.poll(texts).toEqual(['Der erste Satz ist da.', 'Der zweite Satz ist auch da.', 'Hier steht Code.', 'Und hang bleibt offen.']);
    expect((await heard(page)).voiceStarts).toBeGreaterThanOrEqual(3);
  });

  await test.step('a new message stops it at once', async () => {
    const { voiceStops } = await heard(page);
    await page.keyboard.type('Und jetzt?');
    await page.keyboard.press('Enter');
    await expect(button).toHaveAttribute('data-voice', 'on');
    expect((await heard(page)).voiceStops).toBeGreaterThan(voiceStops);
    write(' kommt noch etwas.');
    const first = answer;
    finish();
    await expect.poll(() => answer !== first).toBe(true);
    write('Die neue Antwort. U');
    await expect.poll(() => texts().at(-1)).toBe('Die neue Antwort.');
    expect(texts()).toHaveLength(5);
  });

  await test.step('the button silences the answer that is written, and once more puts reading off and on', async () => {
    await button.click();
    await expect(button).toHaveAttribute('data-voice', 'on');
    await button.click();
    await expect(button).toHaveAttribute('data-voice', 'off');
    await button.click();
    await expect(button).toHaveAttribute('data-voice', 'reading');
    await expect.poll(texts).toHaveLength(6);
    expect(texts().at(-1)).toBe('Die neue Antwort.');
  });

  await test.step('switched off, it leaves no button, no command and no sound', async () => {
    write('nd hang noch einmal. X');
    await expect.poll(() => texts().at(-1)).toBe('Und hang noch einmal.');
    const { voiceStops } = await heard(page);
    await page.keyboard.press('Control+,');
    await page.locator('.category', { hasText: 'Panels and plugins' }).click();
    await page.locator('#plugin-voice').click();
    await expect(page.locator('.category', { hasText: 'Voice' })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(button).toHaveCount(0);
    expect((await heard(page)).voiceStops).toBeGreaterThan(voiceStops);
    await expect.poll(running).toEqual([]);
  });
});
