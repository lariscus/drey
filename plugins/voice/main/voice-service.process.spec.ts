import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { writeFakeModel } from '../../../test-support/fake-speech';
import { NORMAL_SPEED } from '../shared/voice';
import { ChoiceStore } from './choice-store';
import { BothComputer } from '../../../test-support/both-computer';
import { noRecognition } from '../../../test-support/voice-setup';
import { Languages } from './languages';
import { SpeechProgram } from './speech-program';
import { VOICE_LIST } from './voice-list';
import { VoicePlaces } from './voice-places';
import { VoiceService } from './voice-service';

let root: string;
let model: string;
let service: VoiceService;
let none: Languages;

const calls = async (): Promise<{ text: string; args: string[]; env: Record<string, string> }[]> =>
  (await readFile(path.join(model, 'calls.jsonl'), 'utf8').catch(() => '')).split('\n').filter((line) => line !== '').map((line) => JSON.parse(line) as never);
/** A service with own files alone, unless `languages` says otherwise. */
const open = (silenceMs?: number, languages = none): VoiceService =>
  new VoiceService({ store: new ChoiceStore(root), program: new SpeechProgram(silenceMs), languages, list: VOICE_LIST, recognition: noRecognition, both: new BothComputer(root, { placed: false }).both, installable: true });

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'drey-voice-'));
  model = path.join(root, 'model');
  await writeFakeModel(model);
  const places = new VoicePlaces(path.join(root, 'local'), VOICE_LIST);
  none = new Languages({ list: VOICE_LIST, places, loader: { load: () => Promise.reject(new Error('nothing is loaded here')) }, starts: () => Promise.resolve(false), changed: () => undefined });
  service = open();
});

afterEach(async () => {
  await service.end();
  await rm(root, { recursive: true, force: true });
});

describe('the speech program', () => {
  it('says a sentence with the chosen voice, from local files, without a way to the network', async () => {
    vi.stubEnv('HF_TOKEN', 'secret');
    await service.choose({ program: process.execPath });
    const both = { choices: [{ id: 'anna' }, { id: 'juergen' }], voice: 'anna' };
    expect(await service.choose({ model })).toMatchObject({ own: 'all', languages: { de: both, en: both }, fault: null, ownFault: null });
    await service.chooseVoice('de', 'juergen');
    const sound: Buffer[] = [];
    expect(await service.speak('Grüße.', 'de', (samples) => sound.push(samples))).toEqual({ kind: 'said' });
    vi.unstubAllEnvs();
    expect(sound.every((samples) => samples.length % 2 === 0)).toBe(true);
    expect(Buffer.concat(sound)).toHaveLength(2 * Math.round(7200 / NORMAL_SPEED)); // a tone without silence, said faster
    const [call] = await calls();
    expect(call!.text).toBe('Grüße.');
    expect(call!.args.join(' ')).toContain('juergen.safetensors');
    expect(call!.args.join(' ')).not.toContain('Grüße');
    expect(call!.env).toMatchObject({ HTTPS_PROXY: 'http://127.0.0.1:0', HF_ENDPOINT: 'http://127.0.0.1:0' });
    expect(call!.env).not.toHaveProperty('HF_TOKEN');
    const description = await readFile(path.join(root, 'voice', 'model.yaml'), 'utf8');
    expect(description).toContain(`weights_path: '${model.replaceAll('\\', '/')}/model.safetensors'`);
    expect(description.replace(/^#.*$/m, '')).not.toMatch(/hf:|gone/);
  });

  it('reads both languages with own files that were chosen before there was anything else, and leaves the choice as it is', async () => {
    const text = JSON.stringify({ program: process.execPath, model, voice: 'juergen', speed: 1.3, checked: process.execPath });
    await mkdir(path.join(root, 'voice'));
    await writeFile(path.join(root, 'voice', 'choice.json'), text);
    service = open();
    expect(await service.setup()).toMatchObject({ own: 'all', speed: 1.3, fault: null, languages: { de: { state: 'none', voice: 'juergen' }, en: { voice: 'juergen' } } });
    expect(await readFile(path.join(root, 'voice', 'choice.json'), 'utf8')).toBe(text);
  });

  it('knows the pause that sends, and takes no other than the listed ones', async () => {
    await mkdir(path.join(root, 'voice'));
    for (const [kept, pause] of [[5, 5], [0, 0], [0.1, 2]]) {
      await writeFile(path.join(root, 'voice', 'choice.json'), JSON.stringify({ pause: kept }));
      service = open();
      expect((await service.setup()).listening.pause).toBe(pause);
    }
  });

  it('reads one language with own files, and the other one too while nothing else is there for it', async () => {
    await service.choose({ program: process.execPath });
    await service.choose({ model });
    expect(await service.choose({ own: 'de' })).toMatchObject({ fault: null, languages: { de: { voice: 'anna' }, en: { voice: null } } });
    expect(await service.speak('Fine.', 'en', () => undefined)).toEqual({ kind: 'said' });
    expect(await service.choose({ own: 'none' })).toMatchObject({ fault: 'no_voice', ownFault: null });
    expect(await service.speak('Fine.', 'en', () => undefined)).toEqual({ kind: 'fault', fault: 'no_voice' });
  });

  it('takes a voice of the user whatever its name and size', async () => {
    await writeFile(path.join(model, 'Meine Stimme 2.safetensors'), 'x');
    await service.choose({ program: process.execPath });
    await service.choose({ model });
    expect((await service.chooseVoice('de', 'Meine Stimme 2')).languages.de.voice).toBe('Meine Stimme 2');
    expect(await service.speak('Gut.', 'de', () => undefined)).toEqual({ kind: 'said' });
    expect((await calls())[0]!.args.join(' ')).toContain('Meine Stimme 2.safetensors');
  });

  it('starts with Anna where the folder holds her, else with the first voice', async () => {
    await writeFile(path.join(model, 'adam.safetensors'), '');
    await service.choose({ program: process.execPath });
    expect((await service.choose({ model })).languages.de.voice).toBe('anna');
    await rm(path.join(model, 'anna.safetensors'));
    expect((await service.choose({ model })).languages.de.voice).toBe('adam');
  });

  it('remembers the choice for the next start', async () => {
    await service.choose({ program: process.execPath });
    await service.choose({ model });
    expect(await open().setup()).toMatchObject({ program: process.execPath, model, fault: null });
  });

  it('ends at once when it is stopped, when a new sentence comes and with the plugin', async () => {
    await service.choose({ program: process.execPath });
    await service.choose({ model });
    const begin = () => new Promise<{ ended: ReturnType<VoiceService['speak']> }>((resolve) => {
      const ended = service.speak('hang', 'de', () => resolve({ ended }));
    });
    const first = await begin();
    service.stop();
    expect(await first.ended).toEqual({ kind: 'stopped' });
    const second = await begin();
    const third = await begin();
    expect(await second.ended).toEqual({ kind: 'stopped' });
    await service.end();
    expect(await third.ended).toEqual({ kind: 'stopped' });
  });

  it('gives the words of a crash, and gives up on a program that hangs', async () => {
    service = open(1_500);
    await service.choose({ program: process.execPath });
    await service.choose({ model });
    expect(await service.speak('crash', 'de', () => undefined)).toEqual({ kind: 'failed', words: 'the voice is broken' });
    expect(await service.speak('hang', 'de', () => undefined)).toMatchObject({ kind: 'failed' });
    expect(await service.speak('Geht wieder.', 'de', () => undefined)).toEqual({ kind: 'said' });
  });
});

describe('a wrong choice', () => {
  it('is named', async () => {
    expect((await service.setup()).fault).toBe('no_voice');
    await service.choose({ model });
    expect((await service.choose({ program: path.join(root, 'gone.exe') })).fault).toBe('program_gone');
    // Node without the script is a program, but no speech program.
    await rm(path.join(model, 'generate'));
    expect((await service.choose({ program: process.execPath })).fault).toBe('program_wrong');
    await writeFakeModel(model);
    expect((await service.choose({ model })).fault).toBeNull();
    expect((await service.choose({ model: path.join(root, 'gone') })).fault).toBe('model_gone');
  });

  it.each([
    ['model_no_description', (folder: string) => rm(path.join(folder, 'model.yaml'))],
    ['model_incomplete', (folder: string) => rm(path.join(folder, 'tokenizer.json'))],
    ['model_remote', (folder: string) => writeFile(path.join(folder, 'model.yaml'), 'weights_path: model.safetensors\nother: https://example.com/a\n')],
    ['model_no_voice', async (folder: string) => void (await Promise.all(['anna', 'juergen'].map((name) => rm(path.join(folder, `${name}.safetensors`)))))],
  ])('%s', async (fault, breakIt) => {
    await service.choose({ model });
    await service.choose({ program: process.execPath });
    await breakIt(model);
    expect((await service.choose({ model })).fault).toBe(fault);
  });
});
