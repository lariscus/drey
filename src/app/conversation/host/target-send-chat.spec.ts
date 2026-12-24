import { describe, expect, it } from 'vitest';
import type { ConversationTarget, ConversationThread, TurnRequest } from '../../../../shared/plugin-api/renderer';
import { hostParts } from './composer-fixtures';
import { DraftStore } from './drafts';
import { memoryStorage } from './draft-storage-fake';
import { DraftWatch } from './draft-watch';
import { chatThread, settle } from './draft-world';
import { conversationKeyOn } from './place';
import { createTargetController } from './targets';
import { fixture } from './targets-fixture';

/** D-293: a message is for the chat it was sent in, from Enter to the target, whatever is clicked meanwhile. */

/** One target whose opens and turns the spec ends; `whole`: it takes the turn whole (the Assistant's kind). */
async function world(whole: boolean) {
  const opens: { readonly chat: string | null; resolve(thread: ConversationThread): void }[] = [];
  const open = (chat: string | null): Promise<ConversationThread> => new Promise((resolve) => opens.push({ chat, resolve }));
  const target = {
    id: 't.p',
    label: 'Pia', // i18n-ignore: spec data, never on screen
    ...(whole ? { responder: 'r', sendTurn: () => open(null) } : {}),
    thread: () => open(null),
    open,
    newThread: () => Promise.resolve(chatThread(null, { newChat: 'n' })),
    send: () => open(null),
    act: () => open(null),
  } as unknown as ConversationTarget;
  const { api } = fixture();
  const turns: { readonly turn: TurnRequest; end(thread?: ConversationThread): void }[] = [];
  (api.conversations as { startTurn: unknown }).startTurn = (_id: string, turn: TurnRequest) => ({
    result: new Promise((resolve) => turns.push({ turn, end: (thread) => resolve(thread === undefined ? { text: '', error: 'down' } : { text: '', detail: thread }) })),
    cancel: () => undefined,
  });
  const targets = createTargetController(api, { ...hostParts(api), targets: () => [target] });
  const storage = memoryStorage();
  const drafts = new DraftStore({ storage, privacyOf: async () => 'open' });
  new DraftWatch(targets, drafts);
  targets.select('t.p');
  await settle();
  const answer = async (chat: string): Promise<void> => {
    opens.filter((one) => one.chat === chat).forEach((one) => one.resolve(chatThread(chat)));
    await settle();
  };
  const named = (): unknown[] => turns.map((one) => one.turn.conversation);
  return { targets, drafts, storage, opens, turns, answer, named };
}

describe('a message and the chat it was sent in (D-293)', () => {
  it('sent while its chat is opening: not sent once he went on, and the next chat takes one of its own at once', async () => {
    for (const whole of [true, false]) {
      const w = await world(whole);
      void w.targets.openThread('g.md');
      const sending = w.targets.send('for g');
      await settle();
      void w.targets.openThread('b.md');
      expect(await sending).toBe(false); // also where g never opens: the wait is over with the move
      expect([w.targets.busy(), w.named()]).toEqual([false, []]);
      void w.targets.send('for b');
      await w.answer('b.md');
      expect(w.named()).toEqual([{ id: 'b.md' }]);
      await w.answer('g.md');
      expect(w.named()).toEqual([{ id: 'b.md' }]);
    }
  });

  it('sent before the first chat is placed: it waits for that one, and is not sent into another', async () => {
    for (const whole of [true, false]) {
      const w = await world(whole);
      const sending = w.targets.send('at the start');
      await settle();
      expect(w.named()).toEqual([]);
      void w.targets.openThread('b.md');
      await w.answer('b.md');
      expect([await sending, w.named()]).toEqual([false, []]);
    }
  });

  it('a new chat is named by its token', async () => {
    const w = await world(true);
    await w.targets.newThread();
    void w.targets.send('hello');
    await settle();
    expect(w.named()).toEqual([{ id: null, newChat: 'n' }]);
  });
});

describe('a new chat whose first message failed (D-293)', () => {
  it('what is typed in it stays off the disk, also once a later message gave it its id: nobody knows what the first one read', async () => {
    const w = await world(true);
    await w.targets.newThread();
    const failing = w.targets.send('one');
    await settle();
    w.turns[0]!.end();
    await settle(); // the host asks the target what is open now
    w.opens.at(-1)!.resolve(chatThread(null, { newChat: 'n' }));
    await failing;
    const sending = w.targets.send('again');
    await settle();
    w.drafts.set(conversationKeyOn(w.targets), 'about what it read');
    w.turns[1]!.end(chatThread('made.md'));
    await sending;
    await settle();
    expect([conversationKeyOn(w.targets), w.drafts.text('t.p|made.md'), w.storage.items.size]).toEqual(['t.p|made.md', 'about what it read', 0]);
  });
});
