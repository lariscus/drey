import * as fs from 'node:fs';
import * as path from 'node:path';
import { test, expect, type ElectronApplication } from './fixtures/drey';
import { cutAfter, fakeInstall, reset, VoiceHosts } from '../test-support/voice-hosts';
import type { VoiceList } from '../plugins/voice/main/voice-list';

/**
 * A language is installed from the page, over the real window and the real requests of the main process. The two hosts
 * are a server of the spec, and the list names a fake program: both are put into the running main process from outside,
 * as Drey itself has no way to another list or another host.
 */
const hosts = new VoiceHosts();

test.use({
  seedVault: { 'notiz.md': '# Note\n' },
  launchArgs: ['--mute-audio'],
  launchEnv: async ({}, use, testInfo) => use({ LOCALAPPDATA: testInfo.outputPath('local'), XDG_DATA_HOME: testInfo.outputPath('local') }),
  appConfig: { llm: { enabled: true, provider: 'openai-compat', baseUrl: 'http://127.0.0.1:9/v1', apiKey: null, model: 'mock-model' }, plugins: { disabled: ['sample'], enabled: ['voice'] } },
});

test.beforeAll(() => hosts.start());
test.afterAll(() => hosts.stop());

/** Every request of the main process goes to the server of the spec, and the plugin's list is `list`. */
const reroute = (app: ElectronApplication, list: VoiceList, port: number): Promise<void> =>
  app.evaluate(
    ({ net }, given) => {
      const { request } = net;
      net.request = ((options: { url: string }) => {
        const { hostname, pathname } = new URL(options.url);
        return request.call(net, { ...options, url: `http://127.0.0.1:${given.port}/${hostname}${pathname}` });
      }) as typeof net.request;
      const { _cache: loaded } = process.getBuiltinModule('node:module') as unknown as { _cache: Record<string, { exports: { VOICE_LIST: object } }> };
      const name = Object.keys(loaded).find((file) => /voice[\\/]main[\\/]voice-list\.js$/.test(file))!;
      Object.assign(loaded[name]!.exports.VOICE_LIST, given.list);
    },
    { list, port },
  );

test('a language is installed with one press, goes on after a stop, speaks, and is removed', async ({ page, electronApp }, testInfo) => {
  const row = (key: string) => page.locator(`[data-setting-key="voice.${key}"]`);
  const german = row('de');
  const press = (name: string) => german.getByRole('button', { name, exact: true }).click();
  const folder = path.join(testInfo.outputPath('local'), 'Drey', 'voice');
  await page.keyboard.press('Control+,');
  await page.locator('.category', { hasText: 'Voice' }).click();
  await expect(german.locator('.sc-desc')).toHaveText(/^235 MB to download/);
  if (process.platform !== 'win32') {
    await expect(german.getByRole('button', { name: 'Install' })).toBeDisabled();
    return;
  }
  await reroute(electronApp, await fakeInstall(hosts, testInfo.outputDir), hosts.port);

  await test.step('stopped in the middle, it says what is kept', async () => {
    hosts.mishaps.push(reset, cutAfter(30_000_000), cutAfter(10_000_000));
    await press('Install');
    await expect(german.locator('.sc-desc')).toHaveText(/^Downloading · 30 of /);
    hosts.lose();
    await expect(german.locator('.sc-desc')).toHaveText(/^Downloading · 40 of /);
    await expect(row('en').getByRole('button', { name: 'Install' })).toBeDisabled();
    await press('Cancel');
    await expect(german.locator('.sc-desc')).toHaveText(/^Stopped · 40 of \d+ MB are kept$/);
    await expect(row('voice.de').locator('select')).toBeDisabled();
  });

  await test.step('it goes on, is installed and speaks a sentence', async () => {
    await press('Continue');
    await expect(german.locator('.sc-desc')).toHaveText(/^Installed · /, { timeout: 30_000 });
    expect(hosts.asked.filter(({ path: asked }) => asked.endsWith('.zip')).at(-1)!.headers.range).toBe('bytes=40000000-');
    await expect(row('voice.de').locator('select')).toHaveValue('anna');
    const calls = path.join(folder, 'german', '1', 'calls.jsonl');
    await expect.poll(() => (fs.existsSync(calls) ? fs.readFileSync(calls, 'utf8') : '')).toContain('So klingen die Antworten.');
    expect(hosts.asked.every(({ headers }) => headers['accept-encoding'] === 'identity')).toBe(true);
    expect(hosts.asked.some(({ headers }) => headers.cookie !== undefined || headers.authorization !== undefined)).toBe(false);
  });

  await test.step('Try it speaks once more, and the page stays', async () => {
    const button = row('voice.de').locator('.voice-try');
    await expect(button).toHaveText('Try it', { timeout: 20_000 });
    const calls = path.join(folder, 'german', '1', 'calls.jsonl');
    const before = fs.readFileSync(calls, 'utf8').split('\n').length;
    await button.click();
    await expect.poll(() => fs.readFileSync(calls, 'utf8').split('\n').length).toBeGreaterThan(before);
    await expect(button).toHaveText('Try it', { timeout: 20_000 });
    await expect(page.locator('.toast', { hasText: 'undefined' })).toHaveCount(0);
  });

  await test.step('with another program in its place it does not speak, says so, and loads it again', async () => {
    const program = path.join(folder, 'program', '3.3.0', 'pocket-tts.exe');
    await expect(() => fs.writeFileSync(program, 'another')).toPass({ timeout: 20_000 }); // until the sample is said
    await page.locator('.category', { hasText: 'Appearance' }).click();
    await page.locator('.category', { hasText: 'Voice' }).click();
    await expect(german.locator('.sc-desc')).toHaveText(/^The speech program is no longer the file Drey installed .* from github\.com\.$/);
    await expect(row('voice.de').locator('select')).toHaveText('Cannot speak');
    await expect(row('voice.de').locator('select')).toHaveAttribute('title', 'The speech program is no longer the file Drey installed.');
    await press('Try again');
    await expect(german.locator('.sc-desc')).toHaveText(/^Installed · /, { timeout: 30_000 });
  });

  await test.step('removed, it leaves nothing on the disk', async () => {
    await press('Remove');
    await page.getByRole('dialog').getByRole('button', { name: 'Remove' }).click();
    await expect(german.locator('.sc-desc')).toHaveText(/ to download: /);
    expect(fs.readdirSync(folder).filter((name) => name !== 'loading')).toEqual([]);
  });
});
