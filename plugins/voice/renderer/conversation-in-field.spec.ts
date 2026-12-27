// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/no-restricted-imports -- the spec joins the two halves: the plugin's conversation over the host's real composer */
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { ConversationCard, ConversationMessage, DictationSource } from '../../../shared/plugin-api/renderer';
import { mount, pia, withResizeObserver } from '../../../src/app/conversation/host/composer-fixtures';
import { ComposerTalk } from '../../../src/app/conversation/host/composer-talk';
import { installedLanguage, voiceSetup } from '../../../test-support/voice-setup';
import { Conversation } from './conversation';
import { Listening } from './listening';

/** The real field, the real conversation and the real run of a recognition; the microphone and the program are made up. */
withResizeObserver({ beforeAll, afterAll });
beforeAll(() => void Object.assign(Range.prototype, { getClientRects: () => [], getBoundingClientRect: () => new DOMRect() }));
beforeEach(() => void vi.useFakeTimers());
let destroy: () => void = () => undefined;
afterEach(() => {
  destroy();
  document.body.textContent = '';
  vi.useRealTimers();
});

/** `load`: how long the recognition loads; `last`: how long the last words take; both in milliseconds. */
function talks({ draft = '', load = 5, last = 10 } = {}) {
  let said = '';
  let microphone: ((samples: Float32Array) => void) | null = null;
  let run = 0;
  const listening = new Listening({
    open: (on) => ((microphone = on.heard), Promise.resolve({ close: () => (microphone = null) })),
    listen: (no) => {
      run = no;
      setTimeout(() => listening.heard({ run: no, kind: 'ready' }), load);
      return Promise.resolve({ kind: 'ok' });
    },
    hear: () => undefined,
    finish: (no) => void setTimeout(() => listening.heard({ run: no, kind: 'finished', text: said }), last),
    visible: () => true,
    words: { fault: String, noMicrophone: '', notOpened: '', silence: () => undefined, broken: () => undefined, failed: () => undefined },
  });
  const setup = voiceSetup({ de: installedLanguage() });
  const voice = { reading: false, setup: { ...setup, listening: { ...setup.listening, state: 'installed' as const, pause: 2 as const } }, converse: () => undefined, announce: () => undefined, subscribe: () => () => undefined };
  let hand = 0;
  const conversation = new Conversation({ voice, words: { works: 'works', speaks: 'speaks', decide: 'decide', answer: 'answer', goOn: 'go on' }, hand: () => hand });
  const source: DictationSource = {
    ready: () => true,
    onChange: () => () => undefined,
    start: (on) => {
      const talk = conversation.heard();
      return listening.start({ ...on, words: (text) => (on.words(text), talk?.words(text)), pause: (seconds) => talk?.pause(seconds), ended: (end) => (on.ended(end), talk?.ended(end)) });
    },
  };
  let cards: readonly ConversationCard[] = [];
  let answered = 0;
  let sends: readonly unknown[] = [];
  const talk = new ComposerTalk({ thread: () => ({ id: 's', title: '', messages: [{ id: 'a', role: 'agent', text: '', cards } as ConversationMessage] }), busy: () => sends.length > answered });
  const field = mount(pia, { draft, talk, dictation: { dictation: () => source, microphone: () => Promise.resolve('allowed') } });
  sends = field.sends;
  destroy = () => field.composer.destroy();
  const follow = (): void => (conversation.on(talk) ? conversation.follow() : undefined);
  talk.onChange(follow);
  return {
    ...field,
    conversation,
    talk,
    mic: () => microphone !== null,
    microphone: field.panel.querySelector<HTMLButtonElement>('.mic')!,
    /** He says `text` and is quiet for so many seconds. */
    say: (text: string, quiet = 2.1): void => {
      said = text;
      listening.heard({ run, kind: 'words', text, heard: 0 });
      microphone?.(new Float32Array(1600).fill(0.1));
      for (let tenth = 0; tenth < quiet * 10; tenth++) {
        microphone?.(new Float32Array(1600));
      }
    },
    key: (key: string) => field.panel.querySelector('.cm-content')!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })),
    shows: (next: readonly ConversationCard[]): void => ((cards = next), follow()),
    /** The answer to what he sent is there. */
    answered: async (): Promise<void> => {
      field.sends.at(-1)!.answer(true);
      answered = sends.length;
      follow();
      await vi.advanceTimersByTimeAsync(400);
    },
    touch: (): void => void (hand = Date.now()),
    sent: () => field.sends.map(({ text }) => text),
    wait: (ms = 50) => vi.advanceTimersByTimeAsync(ms),
  };
}

const ASKS: ConversationCard = { id: 'c', kind: 'card', text: '', actions: [{ id: 'ok', label: 'Allow' }] };

it('sends after the pause, is off while the chat works and listens again after the answer', async () => {
  const chat = talks();
  chat.conversation.press(chat.talk);
  await chat.wait();
  chat.say('Write the page.');
  await chat.wait();
  expect([chat.sent(), chat.mic()]).toEqual([['Write the page.'], false]);
  await chat.answered();
  expect(chat.mic()).toBe(true);
});

it('stays off beside an open card, also at a press on the microphone while he corrects', async () => {
  const chat = talks();
  chat.conversation.press(chat.talk);
  await chat.wait();
  chat.say('Yes', 0);
  chat.type('Yes, but');
  await chat.wait();
  chat.shows([ASKS]);
  chat.microphone.click();
  await chat.wait(500);
  expect(chat.mic()).toBe(false);
  chat.shows([]);
  await chat.wait(500);
  expect(chat.mic()).toBe(true);
});

it('begun while he dictates, lets the dictation end first and then sends', async () => {
  const chat = talks();
  chat.microphone.click();
  await chat.wait();
  chat.say('First', 0);
  chat.conversation.press(chat.talk);
  await chat.wait();
  chat.say('Second');
  await chat.wait();
  expect(chat.sent()).toEqual(['First Second']);
});

it('goes on after a message that Enter sent while the recognition was loading', async () => {
  const chat = talks({ draft: 'Hello', load: 300 });
  chat.conversation.press(chat.talk);
  await chat.wait();
  chat.key('Enter');
  await chat.wait();
  await chat.answered();
  await chat.wait(400);
  expect([chat.sent(), chat.mic()]).toEqual([['Hello'], true]);
});

it('goes on after a card that was there only for a moment, however late the last words come', async () => {
  const chat = talks({ last: 900 });
  chat.conversation.press(chat.talk);
  await chat.wait();
  chat.say('Well', 0);
  chat.shows([ASKS]);
  chat.shows([]);
  await chat.wait(1500);
  expect([chat.conversation.on(chat.talk), chat.mic()]).toEqual([true, true]);
});

it('sends nothing while he chooses from a menu of the field, or in a dialog the menu opened', async () => {
  const chat = talks();
  chat.conversation.press(chat.talk);
  await chat.wait();
  chat.say('Look at this file', 1);
  const release = chat.talk.hold();
  chat.say('Look at this file');
  await chat.wait(3000);
  expect([chat.sent(), chat.mic()]).toEqual([[], false]);
  release();
  await chat.wait(500);
  expect([chat.sent(), chat.mic()]).toEqual([[], true]);
});

it('stays off when a card went by itself after long, and goes on when he was at the keyboard', async () => {
  for (const here of [false, true]) {
    const chat = talks();
    chat.conversation.press(chat.talk);
    await chat.wait();
    chat.say('Do it');
    await chat.wait();
      chat.shows([ASKS]);
    await chat.wait(3_600_000);
    if (here) {
      chat.touch();
    }
    chat.shows([]);
    await chat.answered();
    expect(chat.mic()).toBe(here);
    destroy();
  }
});
