import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { writeFakeModel } from '../../../test-support/fake-speech';
import { NORMAL_SPEED } from '../shared/voice';
import { ChoiceStore } from './choice-store';
import { SpeechProgram } from './speech-program';
import { VoiceService } from './voice-service';

let root: string;
let model: string;
let service: VoiceService;

const calls = async (): Promise<{ text: string; args: string[]; env: Record<string, string> }[]> =>
  (await readFile(path.join(model, 'calls.jsonl'), 'utf8').catch(() => '')).split('\n').filter((line) => line !== '').map((line) => JSON.parse(line) as never);
const open = (silenceMs?: number): VoiceService => new VoiceService(new ChoiceStore(root), new SpeechProgram(silenceMs));

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'drey-voice-'));
  model = path.join(root, 'model');
  await writeFakeModel(model);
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
    expect(await service.choose({ model })).toMatchObject({ voices: ['anna', 'juergen'], voice: 'anna', fault: null });
    await service.choose({ voice: 'juergen' });
    const sound: Buffer[] = [];
    expect(await service.speak('Grüße.', (samples) => sound.push(samples))).toEqual({ kind: 'said' });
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

  it('starts with Anna where the folder holds her, else with the first voice', async () => {
    await writeFile(path.join(model, 'adam.safetensors'), '');
    expect((await service.choose({ model })).voice).toBe('anna');
    await rm(path.join(model, 'anna.safetensors'));
    expect((await service.choose({ model })).voice).toBe('adam');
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
      const ended = service.speak('hang', () => resolve({ ended }));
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
    expect(await service.speak('crash', () => undefined)).toEqual({ kind: 'failed', words: 'the voice is broken' });
    expect(await service.speak('hang', () => undefined)).toMatchObject({ kind: 'failed' });
    expect(await service.speak('Geht wieder.', () => undefined)).toEqual({ kind: 'said' });
  });
});

describe('a wrong choice', () => {
  it('is named', async () => {
    expect((await service.setup()).fault).toBe('no_program');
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
