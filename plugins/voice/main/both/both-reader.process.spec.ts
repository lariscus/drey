import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BothComputer, card, spk } from '../../../../test-support/both-computer';
import type { BothSaid } from './both-reader';

let root: string;
let computer: BothComputer;
const say = (text: string, { alone = false, signal = new AbortController().signal, sound = [] as Buffer[] } = {}): Promise<BothSaid> =>
  computer.both.say({ text, answer: 'de', voice: spk(), alone }, (samples) => sound.push(samples), signal);
const setUp = (how: ConstructorParameters<typeof BothComputer>[1] = {}): BothComputer => (computer = new BothComputer(root, how));

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'drey-both-'));
  setUp();
});
afterEach(async () => {
  await computer.both.close();
  await rm(root, { recursive: true, force: true, maxRetries: 5 });
});

describe('a sentence', () => {
  it('is said in its language, calmer where both stand in it', async () => {
    const sound: Buffer[] = [];
    expect(await say('Das ist gut.', { sound })).toBe('said');
    await say('Der Build ist rot.');
    await say('This is fine.');
    const asked = computer.fake.calls().filter(({ text }) => text !== undefined).slice(1); // the first one measures the card
    expect(asked.map(({ language, temperature }) => [language, temperature])).toEqual([['german', 0.9], ['auto', 0.6], ['english', 0.9]]);
    expect(Buffer.concat(sound).length).toBe(2 * 5003);
    expect(computer.cards()).toEqual(['Big card']);
  });

  it('is said in parts where it is longer than the program takes', async () => {
    const text = `${'Grüße an alle. '.repeat(400)}Ende.`;
    expect(await say(text)).toBe('said');
    expect(computer.said().length).toBeGreaterThan(1);
    expect(computer.said().join(' ')).toBe(text);
  });

  it('that is stopped while the model loads is over at once and is never said', async () => {
    setUp({ model: 'slow' });
    const stop = new AbortController();
    const ended = say('Das ist gut.', { signal: stop.signal });
    stop.abort();
    expect(await ended).toBe('stopped');
    expect(computer.said()).toEqual([]);
  });
});

describe('a failure', () => {
  it('is told once; then others read, until the user tries it', async () => {
    expect([await say('Bitte die sofort.'), await say('Weiter.'), computer.both.ended]).toEqual(['ended', 'others', true]);
    computer.both.begin();
    expect(await say('Neu.')).toBe('others');
    computer.both.tryAgain();
    expect([await say('Geht wieder.'), computer.both.ended]).toEqual(['said', false]);
    expect(computer.said()).toEqual(['Bitte die sofort.', 'Geht wieder.']);
  });

  it('while it loads ahead is told with the first sentence', async () => {
    setUp({ model: 'unable' });
    await computer.both.prepare(false);
    expect(await computer.both.voices({ model: null })).toHaveLength(1);
    expect([await say('Eins.'), await say('Zwei.')]).toEqual(['ended', 'others']);
  });

  it('of a sentence is tried once more, and then ends this answer, not the next one', async () => {
    expect([await say('Das ist shy hier.'), await say('mute eins'), await say('Weiter.')]).toEqual(['said', 'ended', 'others']);
    computer.both.begin();
    expect([await say('Neu.'), computer.both.ended]).toEqual(['said', false]);
  });

  it('of a sentence in three answers in a row is a failure of the voice', async () => {
    for (const ended of [false, false, true]) {
      computer.both.begin();
      expect([await say('mute'), computer.both.ended]).toEqual(['ended', ended]);
    }
  });

  it('of a program somebody exchanged is seen before it starts', async () => {
    await writeFile(path.join(computer.folder, 'drey-voice.exe'), 'another'); // of the same length
    expect(await say('Gut.')).toBe('ended');
    expect(computer.fake.children).toEqual([]);
    expect((await computer.both.setup())?.fault).toEqual({ kind: 'exchanged' });
  });
});

describe('an answer', () => {
  it('is read whole by others when the model is late, the next one by this voice', async () => {
    setUp({ waitMs: 0 });
    expect(await say('Eins.')).toBe('others');
    await computer.both.prepare(false); // it is loaded now
    expect(await say('Zwei.')).toBe('others');
    computer.both.begin();
    expect([await say('Drei.'), computer.said()]).toEqual(['said', ['Drei.']]);
  });

  it('waits for the model where nobody else can read', async () => {
    setUp({ waitMs: 0 });
    expect(await say('Eins.', { alone: true })).toBe('said');
  });

  it('is left to others while another program has the memory of the card, unless there are none', async () => {
    computer.devices = [card('Big card', 3.4e9)];
    expect(await say('Eins.')).toBe('others');
    expect([computer.fake.children.length, computer.both.ended]).toEqual([0, false]);
    expect(await say('Eins.', { alone: true })).toBe('said');
  });
});

describe('an answer it began', () => {
  it('is read to its end by it, also when it was unloaded and the memory is short by then', async () => {
    expect(await say('Eins.')).toBe('said');
    await computer.idle();
    computer.devices = [card('Big card', 1e9)];
    void computer.both.prepare(false);
    expect(await say('Zwei.')).toBe('said');
    await computer.idle();
    computer.both.begin();
    expect([await say('Drei.'), computer.fake.children.length]).toEqual(['others', 2]);
  });
});

describe('the graphics card', () => {
  it('is the one with the most memory of its own, and is known by its name after that', async () => {
    computer.devices = [{ ...card('Chip', 30e9, 32e9), type: 'shared' }, card('Small card', 7e9, 8e9), card('Big card')];
    await say('Eins.');
    expect((await computer.store.get()).card).toMatchObject({ name: 'Big card' });
    await computer.both.close();
    const measured = (await computer.store.get()).card;
    setUp();
    computer.devices = [card('Bigger card', 20e9, 24e9), card('Big card')];
    await say('Zwei.');
    expect([computer.cards().at(-1), (await computer.store.get()).card]).toEqual(['Big card', measured]);
  });

  it('is measured again when it is another one', async () => {
    await computer.store.set({ card: { name: 'Gone card', factor: 0.3 } });
    await say('Eins.');
    expect((await computer.store.get()).card?.name).toBe('Big card');
  });

  it('that is too slow reads nothing, and says how slow it is', async () => {
    setUp({ model: 'tired' });
    expect(await say('Eins.')).toBe('ended');
    expect((await computer.both.setup())?.fault).toMatchObject({ kind: 'slow', card: 'Big card' });
    expect(await computer.both.voices({ model: null })).toEqual([]);
    expect(computer.said()).toEqual([]);
  });

  it.each([['blocked', null], ['no_card', []]] as const)('%s', async (kind, devices) => {
    computer.devices = devices;
    expect(await say('Eins.')).toBe('ended');
    expect((await computer.both.setup())?.fault).toEqual({ kind });
    computer.devices = [card('Big card')];
    await computer.both.measureAgain();
    expect([await say('Zwei.'), (await computer.both.setup())?.fault]).toEqual(['said', null]);
  });
});

describe('what is there', () => {
  it('is nothing while Drey has none to offer, and what Windows knows of the card before the download', async () => {
    setUp({ placed: false });
    expect([await computer.both.setup(), await computer.both.voices({ model: root })]).toEqual([null, []]);
    setUp({ placed: false, offered: true });
    computer.check = { kind: 'none' };
    expect(await computer.both.setup()).toMatchObject({ state: 'none', check: { kind: 'none' } });
  });

  it('are Anna and the voices in the model folder, by the names of their files, and no file that is none', async () => {
    const wrong = spk();
    wrong.writeFloatLE(Number.NaN, 400);
    const files = { 'jo.spk': spk(2), 'Zwei Worte.SPK': spk(), 'short.spk': Buffer.alloc(8_188), 'nan.spk': wrong, 'jo.safetensors': spk() };
    await Promise.all(Object.entries(files).map(([name, data]) => writeFile(path.join(root, name), data)));
    const voices = await computer.both.voices({ model: root });
    expect(voices.map(({ label }) => label)).toEqual(['Anna', 'Zwei Worte', 'jo']);
    expect((await computer.both.voice(voices[2]!.id, { model: root }))?.readFloatLE(0)).toBe(2);
    expect(await computer.both.voice('both:own:../jo.spk', { model: path.join(root, 'local') })).toBeNull();
  });

  it('is gone after Remove also when it was about to load', async () => {
    let list: (() => void) | null = null;
    computer.listing = () => new Promise((resolve) => (list = resolve));
    const loads = computer.both.prepare(false);
    await vi.waitFor(() => expect(list).not.toBeNull());
    const removed = computer.both.remove();
    setTimeout(list!, 100);
    await loads;
    expect(await removed).toBe('ended');
    expect(computer.fake.children.every(({ exitCode, signalCode }) => exitCode !== null || signalCode !== null)).toBe(true);
  });

  it('is gone after Remove, the program first', async () => {
    await say('Eins.');
    expect([await computer.both.remove(), await computer.both.setup()]).toEqual(['ended', null]);
    expect(computer.fake.children.every(({ exitCode, signalCode }) => exitCode !== null || signalCode !== null)).toBe(true);
  });
});
