/** The voice for both languages beside the user's own Pocket TTS: who reads what, and who goes on when one fails. */
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { BothComputer, card } from '../../../test-support/both-computer';
import { spk } from '../../../test-support/both-files';
import { writeFakeModel } from '../../../test-support/fake-speech';
import { noRecognition } from '../../../test-support/voice-setup';
import { Languages } from './languages';
import { SpeechProgram } from './speech-program';
import { VOICE_LIST } from './voice-list';
import { VoicePlaces } from './voice-places';
import { VoiceService } from './voice-service';

let root: string;
let model: string;
let computer: BothComputer;
let service: VoiceService;

/** What Pocket TTS was asked to say. */
const others = async (): Promise<string[]> =>
  (await readFile(path.join(model, 'calls.jsonl'), 'utf8').catch(() => '')).split('\n').filter((line) => line !== '').map((line) => (JSON.parse(line) as { text: string }).text);

const open = (how: ConstructorParameters<typeof BothComputer>[1] = {}): VoiceService => {
  computer = new BothComputer(root, how);
  const places = new VoicePlaces(path.join(root, 'local'), VOICE_LIST);
  const languages = new Languages({ list: VOICE_LIST, places, loader: { load: () => Promise.reject(new Error('nothing is loaded here')) }, starts: () => Promise.resolve(false), changed: () => undefined });
  return new VoiceService({ store: computer.store, program: new SpeechProgram(), languages, list: VOICE_LIST, recognition: noRecognition, both: computer.both, installable: true });
};

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'drey-both-service-'));
  model = path.join(root, 'model');
  await writeFakeModel(model);
  await writeFile(path.join(model, 'jo.spk'), spk(2));
  service = open();
  await computer.measured();
  await service.choose({ program: process.execPath });
  await service.choose({ model });
});

afterEach(async () => {
  await service.end();
  await rm(root, { recursive: true, force: true, maxRetries: 5 });
});

it('reads a language with the voice for both where it was chosen, and switches back to the one from before', async () => {
  await service.chooseVoice('de', 'juergen');
  const { languages } = await service.setup();
  expect([languages.de.voice, languages.de.choices.map(({ label, both }) => (both ? `${label}+` : label))]).toEqual(['juergen', ['anna', 'juergen', 'Anna+', 'jo+']]);
  const jo = languages.de.choices.at(-1)!.id;
  expect((await service.chooseVoice('de', jo)).languages).toMatchObject({ de: { voice: jo }, en: { voice: 'anna' } });
  const sound = vi.fn();
  expect(await service.speak('Der Build ist loud .', 'de', sound)).toEqual({ kind: 'said' });
  expect(sound).toHaveBeenCalled();
  expect(await service.speak('Fine.', 'en', () => undefined)).toEqual({ kind: 'said' });
  expect([computer.said(), await others()]).toEqual([['Der Build ist loud .'], ['Fine.']]);
  expect((await service.chooseVoice('de', 'anna')).languages.de.voice).toBe('anna');
  expect(await service.setup()).toMatchObject({ languages: { en: { voice: 'anna' } } });
});

it('goes on with the same sentence when the voice for both ends in it, written for the German voice, and tells it once', async () => {
  await service.chooseVoice('de', 'both:anna');
  const told = vi.fn();
  for (const text of ['Eins.', 'Der Build kann die nicht.', 'Zwei.']) {
    expect(await service.speak(text, 'de', () => undefined, told)).toEqual({ kind: 'said' });
  }
  expect([computer.said(), await others()]).toEqual([['Eins.', 'Der Build kann die nicht.'], ['Der Bild kann die nicht.', 'Zwei.']]);
  expect(told.mock.calls).toEqual([['ended']]);
  expect(await service.setup()).toMatchObject({ fault: null, languages: { de: { voice: 'both:anna' } } });
});

it('ends the reading with its reason where nothing else can read, until it is tried again', async () => {
  await service.choose({ own: 'none' });
  expect(await service.setup()).toMatchObject({ fault: null, ownFault: null, languages: { de: { voice: 'both:anna' }, en: { voice: 'both:anna' } } });
  expect(await service.speak('Bitte die sofort.', 'de', () => undefined)).toEqual({ kind: 'fault', fault: 'both_ended' });
  expect((await service.setup()).fault).toBe('both_ended');
  computer.both.tryAgain();
  expect(await service.speak('Geht.', 'de', () => undefined)).toEqual({ kind: 'said' });
  expect((await service.setup()).fault).toBeNull();
});

it('leaves the rest of an answer with a sentence it cannot say, and says that once', async () => {
  await service.chooseVoice('de', 'both:anna');
  const told = vi.fn();
  for (const text of ['Eins.', 'Das ist mute hier.', 'Zwei.']) {
    expect(await service.speak(text, 'de', () => undefined, told)).toEqual({ kind: 'said' });
  }
  expect([await others(), told.mock.calls]).toEqual([['Das ist mute hier.', 'Zwei.'], [['unsaid']]]);
});

it('ends only this answer, with its reason, at a sentence it cannot say where nothing else can read', async () => {
  await service.choose({ own: 'none' });
  expect(await service.speak('Das ist mute hier.', 'de', () => undefined)).toEqual({ kind: 'fault', fault: 'both_unsaid' });
  expect((await service.setup()).fault).toBeNull();
  await service.prepare(true);
  expect(await service.speak('Geht.', 'de', () => undefined)).toEqual({ kind: 'said' });
});

it('ends the sentence and the program when the computer goes to sleep', async () => {
  await service.chooseVoice('de', 'both:anna');
  const said = service.speak('Das ist endless hier.', 'de', () => undefined);
  await vi.waitFor(() => expect(computer.said()).toHaveLength(1), { timeout: 10_000 });
  await service.sleep();
  expect([await said, computer.both.ended, await others()]).toEqual([{ kind: 'stopped' }, false, []]);
  expect(computer.fake.children.every(({ exitCode, signalCode }) => exitCode !== null || signalCode !== null)).toBe(true);
});

it('says nothing of an answer that was left, neither with this voice nor with the other one', async () => {
  await service.chooseVoice('de', 'both:anna');
  const heard = vi.fn();
  const said = service.speak('Das ist endless hier.', 'de', heard);
  await vi.waitFor(() => expect(computer.said()).toHaveLength(1), { timeout: 10_000 });
  service.stop();
  expect(await said).toEqual({ kind: 'stopped' });
  expect([heard.mock.calls.length, await others()]).toEqual([0, []]);
  expect(await service.speak('Weiter.', 'de', () => undefined)).toEqual({ kind: 'said' });
  expect(computer.fake.children).toHaveLength(1);
});

it('ends the program with the plugin, also while it speaks', async () => {
  await service.chooseVoice('de', 'both:anna');
  const said = service.speak('Das ist endless hier.', 'de', () => undefined);
  await vi.waitFor(() => expect(computer.said()).toHaveLength(1), { timeout: 10_000 });
  await service.end();
  expect(await said).toEqual({ kind: 'stopped' });
  expect(computer.fake.children.map(({ exitCode, signalCode }) => exitCode !== null || signalCode !== null)).toEqual([true]);
  await service.prepare(true);
  expect(computer.fake.children).toHaveLength(1);
});

it('loads the model for an answer that is coming, only where a language is read with it', async () => {
  await service.prepare(false);
  expect(computer.fake.children).toHaveLength(0);
  await service.chooseVoice('en', 'both:anna');
  await service.prepare(false);
  expect([computer.fake.children.length, computer.said()]).toEqual([1, []]);
});

it('leaves an answer to the voice from before, without a word, while the card is full', async () => {
  await service.chooseVoice('de', 'both:anna');
  computer.devices = [card('Big card', 1e9)];
  const told = vi.fn();
  await service.prepare(true);
  expect(await service.speak('Eins.', 'de', () => undefined, told)).toEqual({ kind: 'said' });
  expect([await others(), told.mock.calls.length]).toEqual([['Eins.'], 0]);
});
