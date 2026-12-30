import * as fs from 'node:fs';
import * as path from 'node:path';
import { test, expect, type ElectronApplication, type Page } from './fixtures/drey';
import { microphoneIs } from './fixtures/microphone';
import { FAKE_RECOGNIZER } from '../test-support/fake-recognizer';
import { fakeRecognition } from '../test-support/recognition-files';
import { VoiceHosts } from '../test-support/voice-hosts';

/**
 * Dictating, over the real window with the device Chromium makes up as a microphone: installed from the page, spoken
 * into the message field, given back. The files come from a server of the spec, and a script stands in for the
 * recognizer's process; both are put into the running main process from outside.
 */
const hosts = new VoiceHosts();

test.use({
  seedVault: { 'notiz.md': '# Note\n' },
  launchArgs: ['--mute-audio', '--use-fake-device-for-media-stream'],
  launchEnv: async ({}, use, testInfo) => use({ LOCALAPPDATA: testInfo.outputPath('local'), XDG_DATA_HOME: testInfo.outputPath('local') }),
  appConfig: { llm: { enabled: true, provider: 'openai-compat', baseUrl: 'http://127.0.0.1:9/v1', apiKey: null, model: 'mock-model' }, plugins: { disabled: ['sample'], enabled: ['voice'] } },
});

test.beforeAll(() => hosts.start());
test.afterAll(() => hosts.stop());

const standIns = (app: ElectronApplication, given: { list: object; port: number; recognizer: string }): Promise<void> =>
  app.evaluate(({ net, utilityProcess }, { list, port, recognizer }) => {
    const { request } = net;
    net.request = ((options: { url: string }) => {
      const { protocol, hostname, pathname } = new URL(options.url);
      // Drey's own files come this way too.
      return request.call(net, protocol === 'https:' ? { ...options, url: `http://127.0.0.1:${port}/${hostname}${pathname}` } : options);
    }) as typeof net.request;
    const { fork } = utilityProcess;
    utilityProcess.fork = ((entry, args, options) => fork.call(utilityProcess, /recognizer-entry\.js$/.test(entry) ? recognizer : entry, args, options)) as typeof fork;
    const { _cache: loaded } = process.getBuiltinModule('node:module') as unknown as { _cache: Record<string, { exports: { RECOGNITION_LIST: object } }> };
    const name = Object.keys(loaded).find((file) => /voice[\\/]main[\\/]listening[\\/]recognition-list\.js$/.test(file))!;
    Object.assign(loaded[name]!.exports.RECOGNITION_LIST, list);
  }, given);

/** Remembers every microphone the page opens. */
const watchMicrophones = (page: Page): Promise<void> =>
  page.evaluate(() => {
    const tracks = ((window as unknown as { tracks: MediaStreamTrack[] }).tracks = [] as MediaStreamTrack[]);
    const devices = navigator.mediaDevices;
    const open = devices.getUserMedia.bind(devices);
    devices.getUserMedia = async (wanted) => {
      const stream = await open(wanted);
      tracks.push(...stream.getTracks());
      return stream;
    };
  });
const microphones = (page: Page): Promise<string[]> => page.evaluate(() => (window as unknown as { tracks: MediaStreamTrack[] }).tracks.map(({ readyState }) => readyState));
/** What the page gets when it asks for a device by itself. */
const asked = (page: Page, wanted: MediaStreamConstraints): Promise<string> =>
  page.evaluate((what) => navigator.mediaDevices.getUserMedia(what).then((stream) => (stream.getTracks().forEach((track) => track.stop()), 'open'), (error: DOMException) => error.name), wanted);

test('the recognition is installed, writes down what is said, and gives the microphone back', async ({ page, electronApp, userDataDir }, testInfo) => {
  if (process.platform !== 'win32') {
    await page.keyboard.press('Control+,');
    await page.locator('.category', { hasText: 'Voice' }).click();
    await expect(page.locator('[data-setting-key="voice.listening"]').getByRole('button', { name: 'Install' })).toBeDisabled();
    return;
  }
  const recognizer = testInfo.outputPath('recognizer.cjs');
  fs.writeFileSync(recognizer, FAKE_RECOGNIZER);
  await microphoneIs(electronApp, 'granted');
  await standIns(electronApp, { list: fakeRecognition(hosts), port: hosts.port, recognizer });
  const composer = page.locator('.assistant-composer');
  const mic = composer.locator('.mic');
  const field = composer.locator('.cm-content');
  const row = (key: string) => page.locator(`[data-setting-key="voice.${key}"]`);
  const settings = async (): Promise<void> => {
    await page.keyboard.press('Control+,');
    await page.locator('.category', { hasText: 'Voice' }).click();
  };

  await test.step('without it, the microphone is that of Windows', async () => {
    const strip = page.locator('app-dock[side="right"] app-dock-strip button[data-widget="assistant"]');
    if ((await strip.getAttribute('aria-pressed')) !== 'true') {
      await strip.click();
    }
    await expect(mic).toHaveAttribute('title', 'Dictate (Win+H)');
    expect(await asked(page, { audio: true })).toBe('NotAllowedError');
  });

  await test.step('one press installs it', async () => {
    await settings();
    await expect(row('listening.language').locator('select')).toBeDisabled();
    await row('listening').getByRole('button', { name: 'Install', exact: true }).click();
    await expect(row('listening').locator('.sc-desc')).toHaveText(/^Installed · /, { timeout: 30_000 });
    await expect(row('listening').locator('.voice-bar')).toBeHidden();
    await expect(row('listening.language').locator('select')).toBeEnabled();
    await page.keyboard.press('Escape');
    await expect(mic).toHaveAttribute('title', 'Dictate');
  });

  await test.step('a press listens, another one gives the microphone back and the last words come', async () => {
    await watchMicrophones(page);
    await mic.click();
    await expect(composer.locator('.composer-box')).toHaveClass(/listens/);
    await expect(field).toContainText('Yes, write the page');
    expect(await microphones(page)).toEqual(['live']);
    expect(await asked(page, { audio: true, video: true })).toBe('NotAllowedError');
    await mic.click();
    await expect.poll(() => microphones(page)).toEqual(['ended']);
    await expect(field).toHaveText('Yes, write the page and put it into the manual.');
    await expect(composer.locator('.composer-box')).not.toHaveClass(/listens/);
    expect(await asked(page, { audio: true })).toBe('NotAllowedError');
  });

  await test.step('when the recognition breaks down, the words stay and the microphone goes', async () => {
    await field.press('Control+a');
    await field.press('Delete');
    await settings();
    await row('listening.language').locator('select').selectOption('en');
    await page.keyboard.press('Escape');
    await mic.click();
    await expect(page.locator('.toast')).toHaveText(/Listening ended unexpectedly/);
    await expect(field).toHaveText('Yes, write the page');
    expect(await microphones(page)).toEqual(['ended', 'ended']);
  });

  await test.step('nothing that was said is in the log', () => {
    expect(fs.readFileSync(path.join(userDataDir, 'logs', 'drey.log'), 'utf8')).not.toContain('write the page');
  });
});
