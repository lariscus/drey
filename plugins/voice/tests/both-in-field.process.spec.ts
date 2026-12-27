// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/no-restricted-imports -- the spec joins the halves: the host's real field, the plugin's window side and its main side */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { ConversationMessage, ConversationScreen, DictationSource, DreyPluginApi, ScreenAnswer } from '../../../shared/plugin-api/renderer';
import { mount, pia, withResizeObserver } from '../../../src/app/conversation/host/composer-fixtures';
import { ComposerTalk } from '../../../src/app/conversation/host/composer-talk';
import { BothComputer } from '../../../test-support/both-computer';
import { voiceSetup } from '../../../test-support/voice-setup';
import { Languages } from '../main/languages';
import { SpeechProgram } from '../main/speech-program';
import { VOICE_LIST } from '../main/voice-list';
import { VoicePlaces } from '../main/voice-places';
import { VoiceService } from '../main/voice-service';
import { Awaited } from '../renderer/awaited';
import { Conversation } from '../renderer/conversation';
import { Speaker } from '../renderer/speaker';
import { Voice } from '../renderer/voice';
import { voiceButton } from '../renderer/voice-button';

/** From the message in the field to the program that speaks. Made up: the microphone, the loudspeaker and the program. */
withResizeObserver({ beforeAll, afterAll });
beforeAll(() => void Object.assign(Range.prototype, { getClientRects: () => [], getBoundingClientRect: () => new DOMRect() }));

let root: string;
let computer: BothComputer;
let service: VoiceService;
let destroy: () => void = () => undefined;
beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'drey-both-field-'));
  computer = new BothComputer(root);
  const recognition = { state: () => Promise.resolve({ ...voiceSetup().listening, state: 'installed' as const }) };
  const languages = new Languages({ list: VOICE_LIST, places: new VoicePlaces(path.join(root, 'none'), VOICE_LIST), loader: { load: () => Promise.reject(new Error('nothing is loaded here')) }, starts: () => Promise.resolve(false), changed: () => undefined });
  service = new VoiceService({ store: computer.store, program: new SpeechProgram(), languages, list: VOICE_LIST, recognition, both: computer.both, installable: true });
});
afterEach(async () => {
  destroy();
  document.body.textContent = '';
  await service.end();
  await rm(root, { recursive: true, force: true, maxRetries: 5 });
});

async function open(reads: boolean) {
  const voice = new Voice({
    speaker: (on) => new Speaker({ queue: { play: () => undefined, pause: () => undefined, ahead: () => 0, clear: () => undefined }, speak: ({ text, language }) => service.speak(text, language, () => undefined).then((said) => (said.kind === 'fault' ? { kind: 'failed', words: said.fault } : said)), halt: () => service.stop(), ...on }),
    setup: () => service.setup(),
    keep: () => undefined,
    tell: (words) => expect.fail(words),
  });
  const told: boolean[] = [];
  const awaited = new Awaited(voice, (begins) => (told.push(begins), void service.prepare(begins)));
  const conversation = new Conversation({ voice, words: { works: '', speaks: '', decide: '', answer: '', goOn: '' }, hand: () => 0 });
  const source: DictationSource = { ready: () => true, onChange: () => () => undefined, start: (on) => (conversation.heard(), on.state('listening'), { finish: () => on.ended({ kind: 'finished' }) }) };
  let answered = 0;
  let sends: readonly unknown[] = [];
  const talk = new ComposerTalk({ thread: () => ({ id: 's', title: '', messages: [{ id: 'a', role: 'agent', text: '', cards: [] } as unknown as ConversationMessage] }), busy: () => sends.length > answered });
  const field = mount(pia, { talk, dictation: { dictation: () => source, microphone: () => Promise.resolve('allowed') } });
  sends = field.sends;
  let answer: ScreenAnswer | null = null;
  const listeners = new Set<() => void>([() => void (conversation.on(talk) && conversation.follow())]);
  const changed = (): void => listeners.forEach((listener) => listener());
  talk.onChange(changed);
  const screen = { targetId: () => null, answer: () => answer, talk, onChange: (listener: () => void) => (listeners.add(listener), () => listeners.delete(listener)) } satisfies ConversationScreen;
  await voice.start(reads);
  const api = { i18n: { t: (key: string) => key }, ui: { icon: () => document.createElement('i') }, commands: {} } as unknown as DreyPluginApi;
  const close = voiceButton(api, voice, awaited)(document.createElement('div'), screen);
  destroy = () => (close(), field.composer.destroy());
  return {
    told,
    /** What was written so far is said. */
    quiet: () => vi.waitFor(() => expect(voice.speaking).toBe(false), { timeout: 5_000 }),
    talk: () => conversation.press(talk),
    send: async (text: string) => {
      field.type(text);
      field.send();
      await vi.waitFor(() => expect(field.sends.at(-1)?.text).toBe(text));
      changed();
    },
    writes: (no: number, text: string, state: ScreenAnswer['state'] = 'writing') => ((answer = { no, text, state }), changed()),
    answered: () => (field.sends.at(-1)!.answer(true), (answered = sends.length), changed()),
  };
}
/** So many times the program was started. */
const loaded = (times: number) => vi.waitFor(() => expect(computer.fake.children).toHaveLength(times), { timeout: 5_000 });
const said = (...texts: string[]) => vi.waitFor(() => expect(computer.said()).toEqual(texts), { timeout: 5_000 });

it('loads the model when the first message goes out, before there is a word of the answer', async () => {
  const chat = await open(true);
  expect(chat.told).toEqual([false]); // reading was switched on
  await vi.waitFor(async () => expect((await computer.store.get()).card).not.toBeNull(), { timeout: 5_000 });
  await computer.idle();
  await chat.send('Hallo');
  await loaded(2);
  expect([chat.told, computer.said()]).toEqual([[false, false], []]);
});

it('loads it when a conversation begins, and reads its first answer to the end with one voice', async () => {
  const chat = await open(false);
  expect(computer.fake.children).toEqual([]);
  chat.talk();
  await loaded(1);
  await chat.send('Hallo');
  chat.writes(1, 'Das ist der erste Satz. Und');
  await said('Das ist der erste Satz.');
  await chat.quiet();
  await computer.idle(); // a long errand in the middle of the answer
  chat.writes(1, 'Das ist der erste Satz. Und das ist der zweite.', 'done');
  chat.answered();
  await said('Das ist der erste Satz.', 'Und das ist der zweite.');
});
