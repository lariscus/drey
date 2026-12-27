import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DictationEnd, ScreenState, TalkListener, TalkLook } from '../../../shared/plugin-api/renderer';
import { installedLanguage, voiceSetup } from '../../../test-support/voice-setup';
import type { SendPause } from '../shared/listening';
import type { VoiceSetup } from '../shared/voice-setup';
import { Conversation, type ConversationRun } from './conversation';

const WORDS = { works: 'works', speaks: 'speaks', decide: 'decide', answer: 'answer', goOn: 'go on' };

/** A chat, a voice and a recognition that only write down what they are asked. */
function talks(pause: SendPause = 2) {
  const none = voiceSetup({ de: installedLanguage() });
  const setup: VoiceSetup = { ...none, listening: { ...none.listening, state: 'installed', pause } };
  const did: string[] = [];
  let state: ScreenState = 'idle';
  let look: TalkLook = { words: null, ring: 0 };
  let on: TalkListener | null = null;
  let run: ConversationRun | null = null;
  let told = (): void => undefined;
  const voice = {
    reading: false,
    setup: setup as VoiceSetup | null,
    converse: (yes: boolean) => void did.push(yes ? 'reads' : 'silent'),
    announce: (said: string) => void did.push(`says after "${said}"`),
    subscribe: (listener: () => void) => ((told = listener), () => undefined),
  };
  const conversation = new Conversation({ voice, words: WORDS, hand: () => 0 });
  const screen = {
    state: () => state,
    refused: () => null,
    begin: (listener: TalkListener) => {
      on = listener;
      return {
        listen: (yes: boolean) => {
          did.push(yes ? 'listens' : 'hears no more');
          run = yes ? conversation.heard() : run;
        },
        send: () => void did.push('sends'),
        show: (next: TalkLook) => void (look = next),
        end: () => void did.push('ends'),
      };
    },
  };
  conversation.press(screen);
  /** The chat or the voice changes. */
  const now = (next: ScreenState, reading = false): void => {
    state = next;
    voice.reading = reading;
    conversation.follow();
  };
  const says = (text: string, seconds: number): void => (run!.words(text), run!.pause(seconds));
  /** What he said went out and the chat works on it. */
  const sent = (): void => {
    state = 'working';
    on!.sent();
    run!.ended({ kind: 'finished' });
  };
  const rests = (): Promise<unknown> => vi.advanceTimersByTimeAsync(300);
  return { conversation, screen, voice, did, on: on as unknown as TalkListener, look: () => look, now, says, sent, rests, told: () => told(), ended: (end: DictationEnd) => run!.ended(end), runs: () => did.filter((one) => one === 'listens').length };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe('the pause', () => {
  it('closes the ring after a second and sends once, after two', () => {
    const { says, look, did } = talks();
    says('Yes', 0.9);
    expect(look().ring).toBe(0);
    says('Yes', 1.5);
    expect([look().ring, did.includes('sends')]).toEqual([0.5, false]);
    says('Yes', 2);
    says('Yes', 2.1);
    expect(did.filter((one) => one === 'sends')).toHaveLength(1);
  });

  it('is over when he speaks on', () => {
    const { says, look, did } = talks();
    says('Yes', 1.9);
    says('Yes and', 0);
    expect([look().ring, did.includes('sends')]).toEqual([0, false]);
  });

  it('sends nothing where only Send does', () => {
    const { says, did } = talks(0);
    says('Yes', 30);
    expect(did).not.toContain('sends');
  });

  it('sends nothing once he types or clicks into the text, until he sends it himself', async () => {
    const { says, on, did, now, sent, rests, runs } = talks();
    says('Yes', 1.9);
    on.typing();
    says('Yes', 2);
    now('idle');
    await rests();
    expect([did.includes('sends'), runs()]).toEqual([false, 1]);
    sent();
    now('idle');
    await rests();
    expect(runs()).toBe(2);
  });
});

describe('a round', () => {
  it('is off while the chat works and the answer is read, and listens again after both', async () => {
    const { sent, now, look, rests, runs } = talks();
    sent();
    expect(look().words).toBe('works');
    now('working', true);
    expect(look().words).toBe('speaks');
    now('idle', true);
    await rests();
    expect(runs()).toBe(1);
    now('idle');
    await rests();
    expect([runs(), look().words]).toEqual([2, null]);
  });

  it('is not begun between an answer and the message that waited behind it', async () => {
    const { sent, now, rests, runs } = talks();
    sent();
    now('idle');
    await vi.advanceTimersByTimeAsync(100);
    now('working');
    await rests();
    expect(runs()).toBe(1);
  });

  it('listens at a press on the microphone while the answer is read', () => {
    const { sent, now, on, runs } = talks();
    sent();
    now('working', true);
    on.pressed();
    expect(runs()).toBe(2);
  });

  it('does not listen by itself after more than two minutes of work', async () => {
    const { sent, now, on, look, rests, runs } = talks();
    sent();
    await vi.advanceTimersByTimeAsync(121_000);
    now('idle', true);
    await vi.advanceTimersByTimeAsync(30_000);
    now('idle');
    await rests();
    expect([runs(), look().words]).toEqual([1, 'go on']);
    on.pressed();
    expect(runs()).toBe(2);
  });

  it('listens again when there was nothing to send', () => {
    const { on, ended, look, runs } = talks();
    on.sending();
    expect(look().ring).toBe(1); // closed until the last words are there
    ended({ kind: 'finished' });
    expect(runs()).toBe(2);
  });
});

describe('a card or a dialog', () => {
  it.each<[ScreenState, string]>([['question', 'answer'], ['approval', 'decide']])('of the kind %s keeps the microphone off and is announced once', async (state, words) => {
    const { says, sent, now, on, look, did, rests, runs } = talks();
    says('Delete it', 0);
    sent();
    now(state);
    now(state);
    on.pressed();
    await vi.advanceTimersByTimeAsync(60_000);
    expect([look().words, runs(), did.filter((one) => one.startsWith('says'))]).toEqual([words, 1, ['says after "Delete it"']]);
    now('idle');
    await rests();
    expect(runs()).toBe(2);
  });

  it('that comes while he speaks ends the microphone and sends nothing', () => {
    const { says, now, did } = talks();
    says('Yes', 1.9);
    now('approval');
    says('Yes', 2);
    expect(did.slice(-1)).toEqual(['hears no more']);
  });

  it.each<ScreenState>(['choosing', 'question'])('begun beside one of the kind %s, does not listen before it is gone', async (state) => {
    const { conversation, screen, now, rests, runs } = talks();
    conversation.end();
    now(state);
    conversation.press(screen);
    await rests();
    expect(runs()).toBe(1);
    now('idle');
    await rests();
    expect(runs()).toBe(2);
  });

  it('that he opened himself is not announced', () => {
    const { now, did } = talks();
    now('approval');
    expect(did.some((one) => one.startsWith('says'))).toBe(false);
  });
});

describe('the end', () => {
  it.each<[string, (parts: ReturnType<typeof talks>) => void]>([
    ['the button', ({ conversation, screen }) => conversation.press(screen)],
    ['a run that ends by itself', ({ ended }) => ended({ kind: 'finished' })],
    ['a recognition that breaks', ({ ended }) => ended({ kind: 'broken' })],
    ['a voice that is gone', ({ voice, told }) => ((voice.setup = { ...voice.setup!, fault: 'no_voice' }), told())],
    ['somebody who dictates elsewhere', ({ conversation }) => void conversation.heard()],
  ])('comes with %s', (_name, act) => {
    const parts = talks();
    act(parts);
    expect([parts.conversation.on(parts.screen), parts.did.slice(-2).sort()]).toEqual([false, ['ends', 'silent']]);
  });

  it('leaves nothing that would listen later', async () => {
    const { conversation, sent, now, rests, runs } = talks();
    sent();
    now('idle');
    conversation.end();
    await rests();
    expect(runs()).toBe(1);
  });
});
