/** From the press on Install to a sentence that is said, with Node as the program that is loaded. */
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fakeInstall, VoiceHosts } from '../../../test-support/voice-hosts';
import { ChoiceStore } from './choice-store';
import { BothComputer } from '../../../test-support/both-computer';
import { noRecognition } from '../../../test-support/voice-setup';
import { FileLoader } from '../../../shared/node/file-loader';
import { Languages } from './languages';
import { SpeechProgram } from './speech-program';
import type { VoiceList } from './voice-list';
import { VoicePlaces } from './voice-places';
import { VoiceService } from './voice-service';

let root: string;
let hosts: VoiceHosts;
let list: VoiceList;
let places: VoicePlaces;
let service: VoiceService;

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'drey-installed-'));
  hosts = await new VoiceHosts().start();
  list = await fakeInstall(hosts, root);
  places = new VoicePlaces(path.join(root, 'local'), list);
  const program = new SpeechProgram();
  const languages = new Languages({ list, places, loader: new FileLoader(hosts.ask, list.hosts), starts: (file, folder) => program.fits(file, folder), changed: () => undefined });
  service = new VoiceService({ store: new ChoiceStore(root), program, languages, list, recognition: noRecognition, both: new BothComputer(root, { placed: false }).both, installable: true });
});

afterEach(async () => {
  await service.end();
  await hosts.stop();
  await rm(root, { recursive: true, force: true });
});

const calls = async (language: 'de' | 'en'): Promise<{ text: string; args: string[] }[]> =>
  (await readFile(path.join(places.language(language), 'calls.jsonl'), 'utf8')).trim().split('\n').map((line) => JSON.parse(line) as never);

it('reads each language with what is installed for it, and all with the only one', async () => {
  expect(await service.install('en')).toBe('installed');
  expect(await service.setup()).toMatchObject({ fault: null, languages: { de: { state: 'none', voice: null }, en: { state: 'installed', voice: 'anna' } } });
  expect(await service.speak('Alles gut.', 'de', () => undefined)).toEqual({ kind: 'said' });
  expect(await service.install('de')).toBe('installed');
  expect(await service.speak('Auch gut.', 'de', () => undefined)).toEqual({ kind: 'said' });
  expect((await calls('en')).map(({ text }) => text)).toEqual(['Alles gut.']);
  const [call] = await calls('de');
  expect([call!.text, call!.args.includes(path.join(places.language('de'), 'anna.safetensors'))]).toEqual(['Auch gut.', true]);
  const description = await readFile(call!.args[call!.args.indexOf('--config') + 1]!, 'utf8');
  expect(description).toContain(`tokenizer_path: '${places.language('de').replaceAll('\\', '/')}/tokenizer.json'`);
});

it('ends the voice before a language is removed', async () => {
  await service.install('de');
  const { said } = await new Promise<{ said: Promise<unknown> }>((resolve) => {
    const said = service.speak('hang', 'de', () => resolve({ said }));
  });
  await service.remove('de');
  expect(await said).toEqual({ kind: 'stopped' });
  expect(await service.setup()).toMatchObject({ fault: 'no_voice', languages: { de: { state: 'none' } } });
});

it('removes nothing while another Drey speaks with it', async () => {
  await service.install('de');
  const other = new SpeechProgram();
  const languages = new Languages({ list, places, loader: new FileLoader(hosts.ask, list.hosts), starts: () => Promise.resolve(true), changed: () => undefined });
  const another = new VoiceService({ store: new ChoiceStore(root), program: other, languages, list, recognition: noRecognition, both: new BothComputer(root, { placed: false }).both, installable: true });
  const { said } = await new Promise<{ said: Promise<unknown> }>((resolve) => {
    const said = another.speak('hang', 'de', () => resolve({ said }));
  });
  expect(await service.remove('de')).toBe('busy');
  expect(await service.setup()).toMatchObject({ fault: null, languages: { de: { state: 'installed' } } });
  await another.end();
  await said;
  // Windows gives the files of a program free a moment after its end, and nothing tells when.
  await vi.waitFor(async () => expect(await service.remove('de')).toBe('ended'), { timeout: 10_000 });
});

it('does not end the first start of the program when the other language is removed', async () => {
  await service.install('de');
  const { fits } = SpeechProgram.prototype;
  const started = new Promise<void>((resolve) => {
    vi.spyOn(SpeechProgram.prototype, 'fits').mockImplementation(function (this: SpeechProgram, ...args) {
      const seen = fits.apply(this, args);
      resolve();
      return seen;
    });
  });
  const install = service.install('en');
  await started;
  await service.remove('de');
  expect(await install).toBe('installed');
  vi.restoreAllMocks();
});

it('does not say that no voice is installed when the program is gone or another', async () => {
  await service.install('de');
  await writeFile(places.program, 'x');
  expect(await service.setup()).toMatchObject({ fault: 'program_changed' });
  await rm(places.program);
  expect(await service.setup()).toMatchObject({ fault: 'program_missing' });
  expect(await service.speak('Hallo.', 'de', () => undefined)).toEqual({ kind: 'fault', fault: 'program_missing' });
});

it('says that the program was refused when it no longer starts', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  await service.install('de');
  const script = path.join(places.language('de'), 'generate');
  await writeFile(script, '#'.repeat((await stat(script)).size));
  expect(await service.speak('Hallo.', 'de', () => undefined)).toEqual({ kind: 'fault', fault: 'program_blocked' });
  expect((await service.setup()).languages.de).toMatchObject({ state: 'installed', fault: { kind: 'blocked' }, voice: null });
  vi.restoreAllMocks();
});
