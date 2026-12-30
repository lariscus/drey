import * as fs from 'node:fs';
import * as http from 'node:http';
import { test, expect, type ElectronApplication, type Page } from './fixtures/drey';
import { microphoneIs } from './fixtures/microphone';
import { workerPort } from './fixtures/worker-port';
import { FAKE_RECOGNIZER } from '../test-support/fake-recognizer';
import { writeFakeModel } from '../test-support/fake-speech';
import { fakeRecognition } from '../test-support/recognition-files';
import { VoiceHosts } from '../test-support/voice-hosts';

/**
 * A conversation by voice, over the real window: the device Chromium makes up as a microphone, a script as the
 * recognizer, a fake speech program and a model whose answer the spec writes. The device beeps without an end, so here
 * a pause is known by the words that do not come.
 */
const PORT = workerPort(27431);
const hosts = new VoiceHosts();

test.use({
  seedVault: { 'notiz.md': '# Note\n' },
  launchArgs: ['--mute-audio', '--use-fake-device-for-media-stream'],
  launchEnv: async ({}, use, testInfo) => use({ LOCALAPPDATA: testInfo.outputPath('local'), XDG_DATA_HOME: testInfo.outputPath('local') }),
  appConfig: { llm: { enabled: true, provider: 'openai-compat', baseUrl: `http://127.0.0.1:${PORT}/v1`, apiKey: null, model: 'mock-model' }, plugins: { disabled: ['sample'], enabled: ['voice'] } },
});

/** The answer that is written now, and what the model was asked. */
let answer: http.ServerResponse | null = null;
let asked = 0;
const write = (content: string): void => void answer!.write(`data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`);
const finish = (): void => void answer!.end('data: [DONE]\n\n');
const server = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (chunk: Buffer) => (raw += chunk.toString()));
  req.on('end', () => {
    if (raw.includes('"stream":true')) {
      asked += raw.includes('Yes, write the page and put it into the manual.') ? 1 : 0;
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.flushHeaders();
      answer = res;
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(req.method === 'GET' ? { data: [{ id: 'mock-model' }] } : { choices: [{ message: { content: 'Title' } }] }));
  });
});
test.beforeAll(async () => {
  await hosts.start();
  await new Promise<void>((resolve, reject) => void server.once('error', reject).listen(PORT, '127.0.0.1', resolve));
});
test.afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => void server.close(() => resolve()));
  await hosts.stop();
});

/** The next open dialogs answer with a program and with the folder of a model. */
const standIns = (app: ElectronApplication, given: { list: object; port: number; recognizer: string; program: string; model: string }): Promise<void> =>
  app.evaluate(({ net, utilityProcess, dialog }, { list, port, recognizer, program, model }) => {
    const { request } = net;
    net.request = ((options: { url: string }) => {
      const { protocol, hostname, pathname } = new URL(options.url);
      return request.call(net, protocol === 'https:' ? { ...options, url: `http://127.0.0.1:${port}/${hostname}${pathname}` } : options);
    }) as typeof net.request;
    const { fork } = utilityProcess;
    utilityProcess.fork = ((entry, args, options) => fork.call(utilityProcess, /recognizer-entry\.js$/.test(entry) ? recognizer : entry, args, options)) as typeof fork;
    const { _cache: loaded } = process.getBuiltinModule('node:module') as unknown as { _cache: Record<string, { exports: { RECOGNITION_LIST: object } }> };
    const name = Object.keys(loaded).find((file) => /voice[\\/]main[\\/]listening[\\/]recognition-list\.js$/.test(file))!;
    Object.assign(loaded[name]!.exports.RECOGNITION_LIST, list);
    dialog.showOpenDialog = ((...args: { properties?: string[] }[]) => Promise.resolve({ canceled: false, filePaths: [args.at(-1)?.properties?.includes('openDirectory') === true ? model : program] })) as typeof dialog.showOpenDialog;
  }, given);

/** Both the recognition and a voice, from the settings. */
async function setUp(page: Page): Promise<void> {
  const row = (key: string) => page.locator(`[data-setting-key="voice.${key}"]`);
  await expect(row('listening.pause').locator('select')).toBeDisabled();
  await row('listening').getByRole('button', { name: 'Install', exact: true }).click();
  await expect(row('listening').locator('.sc-desc')).toHaveText(/^Installed · /, { timeout: 30_000 });
  await expect(row('listening.pause').locator('select')).toHaveValue('2');
  await page.locator('.voice-fold').click();
  await row('model').getByRole('button', { name: 'Choose…' }).click();
  await row('program').getByRole('button', { name: 'Choose…' }).click();
  await expect(page.locator('.voice-fault')).toHaveCount(0);
  await page.keyboard.press('Escape');
}

test('a pause sends, the answer is read, and the microphone goes on again', async ({ page, electronApp }, testInfo) => {
  const [recognizer, model] = [testInfo.outputPath('recognizer.cjs'), testInfo.outputPath('model')];
  fs.writeFileSync(recognizer, FAKE_RECOGNIZER);
  await writeFakeModel(model);
  await microphoneIs(electronApp, 'granted');
  await standIns(electronApp, { list: fakeRecognition(hosts), port: hosts.port, recognizer, program: process.execPath, model });
  const composer = page.locator('.assistant-composer');
  const [talk, voice, mic, box, empty] = ['.talk-button', '.voice-button', '.mic', '.composer-box', '.composer-placeholder'].map((part) => composer.locator(part)) as [ReturnType<Page['locator']>, ReturnType<Page['locator']>, ReturnType<Page['locator']>, ReturnType<Page['locator']>, ReturnType<Page['locator']>];
  const strip = page.locator('app-dock[side="right"] app-dock-strip button[data-widget="assistant"]');
  if ((await strip.getAttribute('aria-pressed')) !== 'true') {
    await strip.click();
  }

  await test.step('grey with the reason, and it leads to the settings', async () => {
    await expect(talk).toHaveAttribute('title', 'Talk: Listening is not installed. Click to open the settings.');
    await talk.click();
    await setUp(page);
    await expect(talk).toHaveAttribute('title', 'Talk');
  });

  await test.step('what is said goes out after a pause', async () => {
    await talk.click();
    await expect(talk).toHaveAttribute('aria-pressed', 'true');
    await expect(box).toHaveClass(/listens/);
    await expect(composer.locator('.send-ring')).toBeVisible();
    await expect.poll(() => asked).toBe(1);
    await expect(empty).toHaveText('The microphone is off until the answer is here');
    await expect(box).not.toHaveClass(/listens/);
  });

  await test.step('the answer is read, then he is heard again', async () => {
    write('Das ist die Antwort. Und');
    await expect(voice).toHaveAttribute('data-voice', 'reading');
    await expect(empty).toHaveText('Press the microphone to speak now');
    write(' mehr nicht.');
    finish();
    await expect(box).toHaveClass(/listens/, { timeout: 15_000 });
  });

  await test.step('while a dialog waits the microphone is off, and nothing goes out', async () => {
    await expect(composer.locator('.cm-content')).toContainText('Yes');
    await page.keyboard.press('Control+p');
    await expect(box).not.toHaveClass(/listens/);
    await expect(composer.locator('.cm-content')).toHaveText('Yes, write the page and put it into the manual.');
    await page.waitForTimeout(2_500); // longer than the pause
    expect(asked).toBe(1);
    await page.keyboard.press('Escape');
    await expect(box).toHaveClass(/listens/);
  });

  await test.step('Escape ends it, and the switch of the loudspeaker is as before', async () => {
    await composer.locator('.cm-content').press('Escape');
    await expect(talk).toHaveAttribute('aria-pressed', 'false');
    await expect(mic).not.toHaveClass(/\bon\b/);
    await expect(voice).toHaveAttribute('data-voice', 'off');
    expect(asked).toBe(1);
  });
});
