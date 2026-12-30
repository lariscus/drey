/** The driver of drey-voice against a stand-in that dies, hangs, writes half a frame or answers too late. */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeBothVoice } from '../../../../test-support/fake-both-voice';
import type { BothResult, BothSentence } from './both-files';
import { BothVoice } from './both-voice';
import { listDevices } from './devices';
import type { VoiceLimits } from './running-voice';

const LIMITS: VoiceLimits = { loadMs: 20_000, firstMs: 400, silentMs: 400, stopMs: 400, goneMs: 5_000 };
const never = new AbortController().signal;

let root: string;
let fake: FakeBothVoice;
let voice: BothVoice;

const sentence = (text: string, first = 1): BothSentence => ({ text, language: 'auto', temperature: 0.6, seed: 1, voice: Buffer.alloc(8192, first) });
const open = (limits: Partial<VoiceLimits> = {}, keptMs?: number): BothVoice => (voice = new BothVoice(fake.start, { ...LIMITS, ...limits }, keptMs));
const says = (text: string, sound: Buffer[] = [], signal: AbortSignal = never): Promise<BothResult> => voice.speak(fake.files(), sentence(text), (samples) => sound.push(samples), signal);
/** Resolves with the first sound; the sentence goes on. */
const begins = (text: string, model?: string) => {
  const stop = new AbortController();
  const sound: Buffer[] = [];
  return new Promise<{ sound: Buffer[]; ended: Promise<BothResult>; stop: AbortController }>((resolve) => {
    const ended = voice.speak(fake.files(model), sentence(text), (samples) => void (sound.push(samples), resolve({ sound, ended, stop })), stop.signal);
  });
};
const asked = (): string[] => fake.calls().flatMap(({ text }) => text ?? []);
const gone = (at = 0): boolean => fake.children[at]!.exitCode !== null || fake.children[at]!.signalCode !== null;
const lives = (pid: number): boolean => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'drey-both-'));
  fake = new FakeBothVoice(root);
  open();
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await voice.close();
  await rm(root, { recursive: true, force: true });
});

describe('a sentence', () => {
  it('is said by a program that stays loaded for the next one', async () => {
    ['GGML_BACKEND_PATH', 'VK_ICD_FILENAMES', 'HTTPS_PROXY', 'HF_TOKEN'].forEach((name) => vi.stubEnv(name, 'x'));
    const sound: Buffer[] = [];
    expect(await says('Grüße an 🦊.', sound)).toEqual({ kind: 'said' });
    expect(Buffer.concat(sound)).toHaveLength(2 * 5003);
    expect(sound.every(({ length }) => length % 2 === 0)).toBe(true);
    expect(await says('Noch einer.')).toEqual({ kind: 'said' });
    expect([fake.children.length, asked()]).toEqual([1, ['Grüße an 🦊.', 'Noch einer.']]);
    const [start] = fake.calls();
    expect(start!.args).toEqual(['--model', path.join(root, 'talker'), '--codec', path.join(root, 'codec'), '--device', 'Big card']);
    expect(start!.env!.filter((name) => /PROXY|GGML|^VK_|TOKEN/i.test(name))).toEqual([]);
    expect(start!.cwd).toBe(path.dirname(process.execPath));
  });

  it('gets the voice it was asked with, which is sent once', async () => {
    for (const first of [1, 1, 2]) {
      await voice.speak(fake.files(), sentence('Gut.', first), () => undefined, never);
    }
    expect(fake.calls().flatMap(({ voice: bytes, first }) => bytes ?? first ?? [])).toEqual([8192, 1, 1, 8192, 2]);
  });

  it('waits for the one before it', async () => {
    const [one, two] = await Promise.all([says('Eins.'), says('Zwei.')]);
    expect([one, two, asked()]).toEqual([{ kind: 'said' }, { kind: 'said' }, ['Eins.', 'Zwei.']]);
  });
});

describe('a stop', () => {
  it('silences the sentence at once, also when the program goes on for a while, and keeps the model', async () => {
    const { sound, ended, stop } = await begins('late');
    stop.abort();
    const heard = sound.length;
    expect(await ended).toEqual({ kind: 'stopped' });
    const next: Buffer[] = [];
    expect(await says('Weiter.', next)).toEqual({ kind: 'said' });
    expect([sound.length, Buffer.concat(next).length, fake.children.length]).toEqual([heard, 2 * 5003, 1]);
  });

  it('keeps a sentence that still waits from ever reaching the program', async () => {
    const { ended, stop } = await begins('late');
    const waiting = new AbortController();
    const second = says('Geheim.', [], waiting.signal);
    waiting.abort();
    stop.abort();
    expect([await ended, await second, await says('Weiter.')]).toEqual([{ kind: 'stopped' }, { kind: 'stopped' }, { kind: 'said' }]);
    expect(asked()).toEqual(['late', 'Weiter.']);
  });

  it('ends a program that does not listen to it, and the next sentence gets a new one', async () => {
    const { ended, stop } = await begins('hang');
    stop.abort();
    expect(await ended).toEqual({ kind: 'stopped' });
    expect(await says('Weiter.')).toEqual({ kind: 'said' });
    expect([gone(0), fake.children.length]).toEqual([true, 2]);
  });

  it('while the model is loaded leaves the loading alone', async () => {
    const stop = new AbortController();
    const first = says('Nie.', [], stop.signal);
    stop.abort();
    expect(await first).toEqual({ kind: 'stopped' });
    expect(await says('Doch.')).toEqual({ kind: 'said' });
    expect([asked(), fake.children.length]).toEqual([['Doch.'], 1]);
  });
});

describe('a program that', () => {
  it.each([
    ['die', 'died', 1],
    ['halfdie', 'died', 0],
    ['hang', 'silent', 1],
    ['half', 'silent', 0],
    ['strange', 'strange', 0],
    ['huge', 'strange', 0],
    ['odd', 'strange', 0],
    ['other', 'strange', 0],
  ] as const)('behaves as in "%s" is ended, the sentence fails, and a new one says the next', async (way, why, heard) => {
    const sound: Buffer[] = [];
    expect(await says(way, sound)).toEqual({ kind: 'failed', why });
    expect(sound).toHaveLength(heard);
    expect(await says('Weiter.')).toEqual({ kind: 'said' });
    expect([gone(0), fake.children.length]).toEqual([true, 2]);
  });

  it('is slow with its first sentence is waited for, and not with a later one', async () => {
    open({ firstMs: 20_000, silentMs: 10 });
    expect(await says('slowly')).toEqual({ kind: 'said' });
    expect(await says('slowly')).toEqual({ kind: 'failed', why: 'silent' });
  });

  it.each(['refuse', 'mute'])('cannot say a sentence (%s) is not started anew', async (way) => {
    expect(await says(way)).toEqual({ kind: 'failed', why: 'refused' });
    expect(await says('Weiter.')).toEqual({ kind: 'said' });
    expect(fake.children).toHaveLength(1);
  });

  it('cannot load the model, takes too long or does not start fails the sentence', async () => {
    const none = { kind: 'failed', why: 'loading' };
    const say = (model: string, program = process.execPath) => voice.speak({ ...fake.files(model), program }, sentence('Hallo.'), () => undefined, never);
    expect(await say('unable')).toEqual(none);
    expect(await say('talker', path.join(root, 'gone.exe'))).toEqual(none);
    open({ loadMs: 300 });
    expect(await say('slow')).toEqual(none);
    await voice.end();
    expect(asked()).toEqual([]);
    expect([gone(0), gone(2)]).toEqual([true, true]);
  });
});

describe('the end', () => {
  it('comes a while after the last sentence', async () => {
    open({}, 200);
    await says('Gut.');
    const exit = new Promise((resolve) => fake.children[0]!.once('exit', resolve));
    expect(gone()).toBe(false);
    await exit;
    expect(await says('Wieder da.')).toEqual({ kind: 'said' });
    expect(fake.children).toHaveLength(2);
  });

  it('takes a program with it that does not notice that nobody speaks to it, and what still waits', async () => {
    const { ended } = await begins('hang', 'deaf');
    const second = voice.speak(fake.files('deaf'), sentence('Hallo.'), () => undefined, never);
    await voice.end();
    expect(await Promise.all([ended, second])).toEqual([{ kind: 'failed', why: 'died' }, { kind: 'failed', why: 'loading' }]);
    expect(gone()).toBe(true);
  });

  it('starts nothing any more once it is for good', async () => {
    const loading = voice.load(fake.files('slow'));
    const waiting = says('Hallo.');
    await voice.close();
    expect([await loading, await waiting, await says('Hallo.')]).toEqual([false, { kind: 'failed', why: 'loading' }, { kind: 'failed', why: 'loading' }]);
    expect(fake.children.filter(({ pid }) => pid !== undefined && lives(pid))).toEqual([]);
  });

  it('ends the program with other files before it starts another one', async () => {
    await says('Eins.');
    expect(await voice.speak(fake.files('talker-2'), sentence('Zwei.'), () => undefined, never)).toEqual({ kind: 'said' });
    expect([fake.children.length, gone(0), gone(1)]).toEqual([2, true, false]);
  });

  const endsWithDrey = async (model: string): Promise<void> => {
    const { drey, voice: started } = fake.startFromAnother(model);
    const pid = await started;
    expect(lives(pid)).toBe(true);
    drey.kill('SIGKILL');
    try {
      // No event tells of the end of a process that somebody else started.
      await expect.poll(() => lives(pid), { timeout: 5_000 }).toBe(false);
    } finally {
      if (lives(pid)) {
        process.kill(pid);
      }
    }
  };

  it('of Drey, however it comes, is the end of the program', () => endsWithDrey('talker'));

  // Windows ends it with Drey by itself; the program exists for Windows alone (`installableOn`).
  it.runIf(process.platform === 'win32')('of Drey is the end also of a program that does not notice that its input closed', () => endsWithDrey('deaf'));
});

describe('the list of the graphics cards', () => {
  it('is read, and nothing is made of another answer or of a program that does not start', async () => {
    const list = () => listDevices(process.execPath, fake.startWith, 5_000);
    expect(await list()).toMatchObject([{ description: 'Big card', type: 'gpu', total: 12e9 }, { type: 'cpu' }]);
    fake.answerWrongly();
    expect(await list()).toBeNull();
    expect(await listDevices(path.join(root, 'gone.exe'))).toBeNull();
  });
});
