// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { ConversationTarget, ConversationThread } from '../../../shared/plugin-api/renderer';
import { assistantWorld, doc, settle, type WorldOptions } from './base-host-fixtures';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- the spec stands in for the host
import { withResizeObserver } from '../../../src/app/conversation/host/composer-fixtures';

/** The base host's queue over the real host and the Assistant plugin: Pia's chat and the Assistant's, each on its first turn. */
withResizeObserver({ beforeAll, afterAll });

let stop: (() => void) | null = null;
afterEach(() => {
  stop?.();
  stop = null;
  document.body.textContent = '';
});

async function start(options: WorldOptions = {}) {
  const w = assistantWorld(options);
  stop = w.stop;
  w.mount();
  await settle();
  return w;
}

/** Pia on a fresh day: her chat has no id before its first answer; each send is held until the spec answers it. */
function freshPia(stops = true) {
  let thread: ConversationThread = { id: null, title: 'New chat', messages: [] };
  const sends: { text: string; chat: string | null; answer(): Promise<void> }[] = [];
  const target = {
    id: 'tickets.mc',
    label: 'Pia',
    dayTopic: 'day',
    guestParts: true,
    stops,
    thread: () => Promise.resolve(thread),
    send: (text: string) =>
      new Promise<ConversationThread>((resolve) => {
        const answer = (): Promise<void> => {
          thread = { ...thread, id: 'day-1', messages: [...thread.messages, { id: `u${sends.length}`, role: 'user', text }, { id: `a${sends.length}`, role: 'agent', text: 'Nothing runs.' }] };
          resolve(thread);
          return settle();
        };
        sends.push({ text, chat: thread.id, answer });
      }),
    act: () => Promise.resolve(thread),
    newThread: () => Promise.resolve(thread),
    open: () => Promise.resolve({ id: 'day-0', title: 'Earlier', messages: [] }),
    history: () => Promise.resolve([]),
  } as unknown as ConversationTarget;
  return { target, sends };
}

describe('a message sent while the conversation still works (D-307)', () => {
  it("in Pia's fresh chat: it waits as the queued chip and goes out in the chat her first answer made", async () => {
    for (const stops of [true, false]) {
      const pia = freshPia(stops);
      const w = await start({ others: [pia.target] });
      await w.lead(pia.target.id);
      await w.ask('What is the status?');
      await w.ask('And what waits on me?');
      expect([pia.sends.length, w.typed(), w.chips().some((one) => one.includes('queued'))]).toEqual([1, '', true]);
      await pia.sends[0]!.answer();
      expect(pia.sends.map((one) => [one.text, one.chat])).toEqual([
        ['What is the status?', null],
        ['And what waits on me?', 'day-1'],
      ]);
      expect([w.typed(), w.chips().some((one) => one.includes('queued'))]).toEqual(['', false]);
      w.stop();
      document.body.textContent = '';
    }
  });

  it("in the Assistant's first chat, behind a turn the chat began with itself (New concept's opening)", async () => {
    const w = await start({ open: [doc('concepts/x.md')] });
    await w.run('assistant.newNoteChat', { path: 'concepts/x.md', opening: 'The idea' });
    await w.ask('And one more thing');
    expect([w.started.length, w.chips().some((one) => one.includes('queued'))]).toEqual([1, true]);
    await w.started[0]!.answer();
    expect(w.started.map((one) => [one.turn.text, one.turn.conversation.id])).toEqual([
      ['The idea', null],
      ['And one more thing', 'chats/new-1.md'],
    ]);
    expect(w.typed()).toBe('');
  });
});
