import { describe, expect, it } from 'vitest';
import type { ConversationPrivacy } from '../../../../shared/conversation';
import { DRAFT_PREFIX } from './draft-disk';
import { memoryStorage } from './draft-storage-fake';
import { DraftWatch } from './draft-watch';
import { conversationKeyOf, DraftStore } from './drafts';
import type { ChatAt } from './target-controller';
import type { TargetController } from './targets';

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** The host's controller as far as the watch reads it, and the state main answers with. */
function world() {
  const at = { holder: 't.pia', chat: 'a.md' as string | null, messages: 0, busy: new Set<string>(), state: 'open' as ConversationPrivacy, mayStay: true, unclear: false, landed: null as string | null };
  let tell = (): void => undefined;
  const targets = {
    activeId: () => at.holder,
    thread: () => ({ id: at.chat, title: '', messages: Array.from({ length: at.messages }) }),
    topic: () => 'day',
    chat: (): ChatAt => ({ no: 7, id: at.chat, work: 'day', isNew: at.chat === null, mayStay: at.chat === null && at.mayStay, unclear: at.unclear }),
    opened: (no: number): ChatAt | null => (no === 7 ? { no, id: at.landed, work: 'day', isNew: at.landed === null, mayStay: at.landed === null && at.mayStay, unclear: at.unclear } : null),
    busyOn: (id: string) => at.busy.has(id),
    subscribe: (listener: () => void) => ((tell = listener), () => (tell = () => undefined)),
  } as unknown as TargetController;
  const storage = memoryStorage();
  const drafts = new DraftStore({ storage, privacyOf: async () => at.state });
  const watch = new DraftWatch(targets, drafts);
  const show = (next: Partial<typeof at>): void => {
    Object.assign(at, next);
    tell();
  };
  return { at, storage, drafts, watch, show, stored: (key: string) => storage.items.get(DRAFT_PREFIX + key) };
}

describe('the drafts follow the conversations (D-293)', () => {
  const chat = conversationKeyOf('t.pia', 'a.md', 'day');

  it('a turn holds its chat’s draft, also once another target is on screen, until it is over', async () => {
    const w = world();
    w.show({ busy: new Set(['t.pia']) });
    w.drafts.set(chat, 'meanwhile');
    w.show({ holder: 'assistant.chat', chat: 'n.md' });
    await settle();
    expect(w.stored(chat)).toBeUndefined();
    w.show({ busy: new Set() });
    await settle();
    expect(w.stored(chat)).toBe('meanwhile');
  });

  it('a chat that became private takes its stored draft off the disk, by a turn here or one from elsewhere', async () => {
    for (const how of ['here', 'elsewhere'] as const) {
      const w = world();
      w.show({});
      w.drafts.set(chat, 'words');
      await settle();
      expect(w.stored(chat)).toBe('words');
      w.at.state = 'private';
      if (how === 'here') {
        w.show({ busy: new Set(['t.pia']) });
        w.show({ busy: new Set() });
      } else {
        w.show({ messages: 2 });
      }
      await settle();
      expect(w.stored(chat)).toBeUndefined();
      expect(w.drafts.text(chat)).toBe('words');
    }
  });

  it('words typed during a new chat’s turn go to the chat it made, also with another target on screen; one nobody named keeps them in memory', async () => {
    const fresh = conversationKeyOf('t.pia', null, 'day', 7);
    const made = conversationKeyOf('t.pia', 'b.md', '');
    for (const state of ['open', 'private'] as const) {
      const named = world();
      named.show({ chat: null, mayStay: false, busy: new Set(['t.pia']), state });
      named.drafts.set(fresh, 'next question');
      named.show({ holder: 'assistant.chat', chat: 'n.md' });
      // The id comes while the turn still runs: nothing is written before it is over.
      named.show({ landed: 'b.md' });
      await settle();
      expect([named.drafts.text(made), named.storage.items.size]).toEqual(['next question', 0]);
      named.show({ busy: new Set() });
      await settle();
      expect([named.drafts.text(fresh), named.stored(fresh), named.stored(made)]).toEqual(['', undefined, state === 'open' ? 'next question' : undefined]);
    }
    // A turn before that one ended without naming a chat: nobody knows what it read.
    const lost = world();
    lost.show({ chat: null, mayStay: false, unclear: true, busy: new Set(['t.pia']) });
    lost.drafts.set(fresh, 'next question');
    lost.show({ holder: 'assistant.chat', chat: 'n.md', landed: 'b.md' });
    lost.show({ busy: new Set() });
    await settle();
    expect([lost.drafts.text(made), lost.storage.items.size]).toEqual(['next question', 0]);
    const unnamed = world();
    unnamed.show({ chat: null, mayStay: false, busy: new Set(['t.pia']) });
    unnamed.drafts.set(fresh, 'about what she read');
    unnamed.show({ busy: new Set() });
    expect(unnamed.storage.items.size).toBe(0);
  });
});
