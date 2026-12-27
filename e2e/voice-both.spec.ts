import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as http from 'node:http';
import * as path from 'node:path';
import { test, expect, type Locator, type Page } from './fixtures/drey';
import { OUT } from './fixtures/fidelity-desk';
import { workerPort } from './fixtures/worker-port';
import { BOTH_LIST, type BothList } from '../plugins/voice/main/both/both-list';
import { bothFiles, bothListOf } from '../test-support/both-files';
import { putIntoApp } from '../test-support/both-in-app';
import { FakeBothVoice } from '../test-support/fake-both-voice';
import { fakeInstall, VoiceHosts, type Mishap } from '../test-support/voice-hosts';

/**
 * The voice for both languages, over the real window: installed from the page, read with in the chat, removed. The hosts
 * are a server of the spec and the program is a script. The model has its real size and is empty: its part files are made
 * as long as the step needs them, so nothing of that size is sent.
 */
const PORT = workerPort(27471);
const hosts = new VoiceHosts();
const CARD = 'NVIDIA GeForce RTX 4070';

test.use({
  seedVault: { 'notiz.md': '# Note\n' },
  launchArgs: ['--mute-audio'],
  launchEnv: async ({}, use, testInfo) => use({ LOCALAPPDATA: testInfo.outputPath('local'), XDG_DATA_HOME: testInfo.outputPath('local') }),
  appConfig: { llm: { enabled: true, provider: 'openai-compat', baseUrl: `http://127.0.0.1:${PORT}/v1`, apiKey: null, model: 'claude-sonnet-5-5' }, plugins: { disabled: ['sample'], enabled: ['voice'] } },
});

/** The answer of the approved picture; the word *die* ends the stand-in, unless it is calm. */
const ANSWER = 'Der Build ist grün. Es fehlt noch die Seite im Handbuch.\n\nThe title in the file is still “Nothing to see here”.\n\nSoll ich den Pull Request öffnen?';
const server = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (chunk: Buffer) => (raw += chunk.toString()));
  req.on('end', () => {
    const stream = raw.includes('"stream":true');
    res.writeHead(200, { 'content-type': stream ? 'text/event-stream' : 'application/json' });
    res.end(stream ? `data: ${JSON.stringify({ choices: [{ delta: { content: ANSWER } }] })}\n\ndata: [DONE]\n\n` : JSON.stringify(req.method === 'GET' ? { data: [{ id: 'claude-sonnet-5-5' }] } : { choices: [{ message: { content: 'Title' } }] }));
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
test.beforeEach(() => test.skip(process.platform !== 'win32', 'the voice for both languages is for Windows'));

/** Both modes of what the approved pictures show. */
async function shoot(page: Page, name: string, part: Page | Locator = page): Promise<void> {
  if (process.env['DREY_FIDELITY_SHOTS'] !== '1') {
    return;
  }
  fs.mkdirSync(OUT, { recursive: true });
  for (const mode of ['light', 'dark']) {
    await page.evaluate((theme) => void (document.documentElement.dataset['theme'] = theme), mode);
    await part.screenshot({ path: path.join(OUT, `voice-both-${name}-${mode}.png`), animations: 'disabled' });
  }
}

const row = (page: Page, key: string): Locator => page.locator(`[data-setting-key="voice.${key}"]`);
const press = (page: Page, name: string, key = 'both'): Promise<void> => row(page, key).getByRole('button', { name, exact: true }).click();
async function dock(page: Page, side: 'left' | 'right', act: 'Show' | 'Hide'): Promise<void> {
  const button = page.locator(`app-titlebar button[aria-label="${act} ${side} dock"]`);
  if (await button.isVisible()) {
    await button.click();
  }
}
/** As wide as in the approved pictures. */
async function openPage(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1500, height: 1050 });
  await dock(page, 'left', 'Hide');
  await dock(page, 'right', 'Hide');
  await page.keyboard.press('Control+,');
  await page.locator('.category', { hasText: 'Voice' }).click();
}

function hashOfZeros(bytes: number): string {
  const [hash, zeros] = [createHash('sha256'), Buffer.alloc(1 << 24)];
  for (let left = bytes; left > 0; left -= zeros.length) {
    hash.update(left < zeros.length ? zeros.subarray(0, left) : zeros);
  }
  return hash.digest('hex');
}
/** Sends the first bytes of what is asked for, and then nothing more. */
const stall = (bytes: number): Mishap => (res, data, from) => {
  res.writeHead(from > 0 ? 206 : 200, { 'content-length': bytes - from, ...(from > 0 ? { 'content-range': `bytes ${from}-${bytes - 1}/${bytes}` } : {}) });
  res.write(data.length > 0 ? data.subarray(from, from + 100) : Buffer.alloc(100));
};

/** The processes that run this script, by their command line: a number alone can belong to another program by now. */
const running = (script: string): string[] =>
  execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `Get-CimInstance Win32_Process -Filter "Name='node.exe'" | ForEach-Object CommandLine`], { encoding: 'utf8', windowsHide: true })
    .split(/\r?\n/)
    .filter((line) => line.includes(script));

test('it is installed, goes on after a stop, reads both languages, gives way when it fails, and is removed', async ({ page, electronApp }, testInfo) => {
  test.setTimeout(240_000);
  const voice = new FakeBothVoice(testInfo.outputDir);
  voice.put('card', CARD);
  const small = bothListOf(bothFiles(), 'talker', hosts);
  const empty = (file: BothList['codec']) => ({ ...file, url: `https://huggingface.co/${file.name}`, sha256: hashOfZeros(file.bytes) });
  const both: BothList = { ...small, talker: empty(BOTH_LIST.talker), codec: empty(BOTH_LIST.codec) };
  await putIntoApp(electronApp, { port: hosts.port, both, voices: await fakeInstall(hosts, testInfo.outputDir), script: voice.stand, node: process.execPath, card: { name: CARD, memory: 12 * 2 ** 30 } });
  const folder = path.join(testInfo.outputPath('local'), 'Drey', 'voice');
  /** What of a file is here, without a byte that was sent. */
  const loaded = (file: BothList['codec'], bytes: number): void => {
    const part = path.join(folder, 'loading', 'both', `${file.sha256}.part`);
    fs.closeSync(fs.openSync(part, 'a'));
    fs.truncateSync(part, bytes);
  };
  const says = row(page, 'both').locator('.sc-desc');
  const texts = (): string[] => voice.calls().flatMap(({ text }) => text ?? []);
  await openPage(page);

  await test.step('it says what it takes, beside the languages', async () => {
    for (const key of ['de', 'en']) {
      await press(page, 'Install', key);
      await expect(row(page, key).locator('.sc-desc')).toHaveText(/^Installed · /, { timeout: 30_000 });
    }
    await expect(says).toHaveText('2.4 GB to download: program from github.com, model from huggingface.co. Takes 3 GB of graphics memory while it reads.');
    await expect(row(page, 'voice.de').getByRole('button', { name: 'Try it', exact: true })).toBeVisible();
    await shoot(page, '02-before', row(page, 'both'));
  });

  await test.step('it is stopped, and goes on where it was', async () => {
    hosts.mishaps.push(stall(both.program.bytes));
    await press(page, 'Install');
    await expect(says).toHaveText('Downloading · 0 MB of 2.4 GB · 0 %');
    await press(page, 'Cancel');
    await expect(says).toHaveText('Stopped · 0 MB of 2.4 GB are kept');
    loaded(both.program, 0);
    loaded(both.talker, 934_000_000 - both.program.bytes);
    hosts.mishaps.push((res, data) => void res.writeHead(200, { 'content-length': data.length }).end(data), stall(both.talker.bytes));
    await press(page, 'Continue');
    await expect(says).toHaveText('Downloading · 934 MB of 2.4 GB · 39 %');
    await expect(row(page, 'listening').getByRole('button', { name: 'Install' })).toHaveAttribute('title', 'Wait until the voice for both languages is downloaded.');
    await shoot(page, '02-download');
    await press(page, 'Cancel');
    await expect(says).toHaveText('Stopped · 934 MB of 2.4 GB are kept');
    await shoot(page, '02-stopped', row(page, 'both'));
  });

  await test.step('installed, it speaks a sentence and reads both languages', async () => {
    loaded(both.talker, both.talker.bytes);
    loaded(both.codec, both.codec.bytes);
    await press(page, 'Continue');
    await expect(says).toHaveText(`Installed · takes 2.4 GB · runs on ${CARD}`, { timeout: 60_000 });
    for (const key of ['voice.de', 'voice.en']) {
      await expect(row(page, key).locator('select')).toHaveValue('both:anna');
      await expect(row(page, key).locator('option')).toHaveText(['Anna', 'Anna (both languages)']);
    }
    await expect.poll(texts).toHaveLength(3); // measured, then two sentences to be heard
    await expect(row(page, 'voice.de').getByRole('button', { name: 'Try it', exact: true })).toBeVisible({ timeout: 20_000 });
    expect(fs.readdirSync(path.join(folder, 'both', '1')).sort()).toEqual([both.codec.name, both.talker.name, 'anna.spk', 'drey-voice.exe'].sort());
    expect(fs.existsSync(path.join(folder, 'loading', 'both'))).toBe(false);
    await shoot(page, '01-installed');
    await page.locator('.voice-credit-lines').scrollIntoViewIfNeeded();
    for (const words of ['qwentts.cpp', 'MIT', 'Qwen', 'Apache 2.0']) {
      await expect(page.locator('.voice-credits').nth(1).getByRole('link', { name: words, exact: true })).toHaveAttribute('href', /^https:\/\//);
    }
    expect(running(voice.stand)).toHaveLength(1);
    await page.keyboard.press('Escape');
  });

  const panel = page.locator('.assistant-panel');
  const speaker = panel.locator('.voice-button');
  const ask = async (): Promise<void> => {
    await panel.locator('.assistant-composer .cm-content').click();
    await page.keyboard.type('Was fehlt noch?');
    await page.keyboard.press('Enter');
  };
  const sentences = ['Der Build ist grün.', 'Es fehlt noch die Seite im Handbuch.', 'The title in the file is still “Nothing to see here”.', 'Soll ich den Pull Request öffnen?'];

  await test.step('it reads an answer in both languages', async () => {
    voice.put('calm');
    await dock(page, 'right', 'Show');
    const strip = page.locator('app-dock[side="right"] app-dock-strip button[data-widget="assistant"]');
    if ((await strip.getAttribute('aria-pressed')) !== 'true') {
      await strip.click();
    }
    await speaker.click();
    await expect(speaker).toHaveAttribute('aria-pressed', 'true');
    await ask();
    await expect.poll(() => texts().slice(-4)).toEqual(sentences);
    await expect(page.locator('.toast')).toHaveCount(0);
    await expect(speaker).toHaveAttribute('data-voice', 'on', { timeout: 20_000 });
    await shoot(page, '04-reads');
  });

  await test.step('when the computer goes to sleep the program ends, and the next answer is read again', async () => {
    const before = texts().length;
    await electronApp.evaluate(({ powerMonitor }) => void powerMonitor.emit('suspend'));
    await expect.poll(() => running(voice.stand)).toEqual([]);
    await ask();
    await expect.poll(() => texts().slice(before)).toEqual(sentences);
    await expect(page.locator('.toast')).toHaveCount(0);
    await expect(speaker).toHaveAttribute('data-voice', 'on', { timeout: 20_000 });
  });

  await test.step('it fails, says so once, and the voice from before reads on', async () => {
    fs.rmSync(path.join(testInfo.outputDir, 'calm'));
    const german = path.join(folder, 'german', '1', 'calls.jsonl');
    const others = (): string => (fs.existsSync(german) ? fs.readFileSync(german, 'utf8') : '');
    await ask();
    const toast = page.getByText('The voice for both languages ended. The voices for German and English read on.');
    await expect(toast).toBeVisible();
    await shoot(page, '04-failed');
    await expect.poll(others, { timeout: 20_000 }).toContain('Handbuch');
    await expect(toast).toHaveCount(1);
  });

  await test.step('removed, it leaves nothing on the disk, and the languages read on', async () => {
    await openPage(page);
    await press(page, 'Remove');
    const dialog = page.getByRole('dialog').filter({ hasText: 'Its 2.4 GB are deleted from this computer.' });
    await dialog.getByRole('button', { name: 'Remove' }).click();
    await expect(says).toHaveText(/^2\.4 GB to download/);
    expect(fs.readdirSync(folder)).not.toContain('both');
    expect(running(voice.stand)).toEqual([]);
    await expect(row(page, 'voice.de').locator('select')).toHaveValue('anna');
  });
});

const COMPUTERS = [
  { name: 'no-card', card: null, says: 'Needs an NVIDIA or AMD graphics card with 6 GB of memory of its own. This computer has none.' },
  { name: 'small', card: { name: 'NVIDIA GeForce RTX 3050', memory: 4 * 2 ** 30 }, says: 'NVIDIA GeForce RTX 3050 has 4 GB of memory of its own, 6 GB are needed.' },
  { name: 'slow', card: { name: 'AMD Radeon RX 6500', memory: 8 * 2 ** 30 }, says: /^AMD Radeon RX 6500 needs [\d.]+ seconds for one second of speech, 0\.6 at most are needed\.$/ },
  { name: 'refused', card: { name: CARD, memory: 12 * 2 ** 30 }, says: 'The files are right, but the program could not be started.' },
] as const;

for (const { name, card, says } of COMPUTERS) {
  test(`a computer that cannot do it says why: ${name}`, async ({ page, electronApp }, testInfo) => {
    const voice = new FakeBothVoice(testInfo.outputDir);
    voice.put('card', card?.name ?? '');
    if (name === 'refused') {
      voice.answerWrongly();
    }
    const model = name === 'slow' ? 'tired' : 'talker';
    await putIntoApp(electronApp, { port: hosts.port, both: bothListOf(bothFiles(model), model, hosts), script: voice.stand, node: process.execPath, card });
    await openPage(page);
    const known = name === 'no-card' || name === 'small';
    if (!known) {
      await press(page, 'Install');
    }
    await expect(row(page, 'both').locator('.sc-desc')).toHaveText(says, { timeout: 30_000 });
    if (known) {
      await expect(row(page, 'both').getByRole('button', { name: 'Install' })).toBeDisabled();
    } else {
      await expect(row(page, 'both').getByRole('button', { name: 'Try again' })).toBeEnabled();
      await expect(row(page, 'voice.de').locator('select')).toBeDisabled();
    }
    await shoot(page, `03-${name}`, row(page, 'both'));
  });
}
