import { describe, expect, it } from 'vitest';
import type { ConversationPrivacy } from '../../../../shared/conversation';
import { DRAFT_MAX_CHARS, DRAFT_PREFIX, type DraftDisk } from './draft-disk';
import { memoryStorage } from './draft-storage-fake';
import { conversationKeyOf, DraftStore } from './drafts';

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
const chat = conversationKeyOf('t.pia', 'chats/a.md', 'w');
const other = conversationKeyOf('t.pia', 'chats/b.md', 'w');
const onDisk = (key: string): string => DRAFT_PREFIX + key;

/** A disk whose chats are in the states of `states` (absent: `open`); `asked` names every question. */
function world(states: Record<string, ConversationPrivacy> = {}, storage = memoryStorage()) {
  const asked: string[] = [];
  const disk: DraftDisk = {
    storage,
    privacyOf: async (target, id) => {
      asked.push(`${target}|${id}`);
      return states[id] ?? 'open';
    },
  };
  return { storage, states, asked, disk, start: () => new DraftStore(disk) };
}

describe('D-293: the drafts outlive the window', () => {
  it('a draft is written once its chat is known to have read nothing Private, and is there after a restart', async () => {
    const w = world();
    const drafts = w.start();
    drafts.set(chat, 'And the 200');
    drafts.set(chat, 'And the 200 MB limit?');
    expect(w.storage.items.size).toBe(0);
    await settle();
    expect(w.asked).toEqual([chat]);
    expect([...w.storage.items]).toEqual([[onDisk(chat), 'And the 200 MB limit?']]);
    const after = w.start();
    expect(after.text(chat)).toBe('And the 200 MB limit?');
    after.set(chat, '');
    expect(w.storage.items.size).toBe(0);
  });

  it('a chat that read Private keeps its draft in memory, the others go to disk', async () => {
    const w = world({ 'chats/a.md': 'private' });
    const drafts = w.start();
    drafts.set(chat, 'Private words');
    drafts.set(other, 'plain');
    await settle();
    expect(drafts.text(chat)).toBe('Private words');
    expect([...w.storage.items]).toEqual([[onDisk(other), 'plain']]);
  });

  it('a draft on disk leaves it once its chat became private in a turn; nothing is written while the turn runs', async () => {
    const w = world();
    const drafts = w.start();
    drafts.set(chat, 'before');
    await settle();
    drafts.hold(chat);
    drafts.set(chat, 'typed while she answers');
    await settle();
    expect(w.storage.items.get(onDisk(chat))).toBe('before');
    w.states['chats/a.md'] = 'private';
    drafts.release(chat);
    await settle();
    expect(w.storage.items.size).toBe(0);
    expect(drafts.text(chat)).toBe('typed while she answers');
  });

  it('what was typed during a turn that read nothing Private is written after it', async () => {
    const w = world();
    const drafts = w.start();
    drafts.hold(chat);
    drafts.set(chat, 'next');
    drafts.release(chat);
    await settle();
    expect(w.storage.items.get(onDisk(chat))).toBe('next');
  });

  it('an answer from before a turn is void', async () => {
    const answers: ((state: ConversationPrivacy) => void)[] = [];
    const storage = memoryStorage();
    const drafts = new DraftStore({ storage, privacyOf: () => new Promise((resolve) => answers.push(resolve)) });
    drafts.set(chat, 'words');
    drafts.hold(chat);
    drafts.release(chat);
    answers[0]!('open');
    await settle();
    expect(storage.items.size).toBe(0);
    answers[1]!('private');
    await settle();
    expect(storage.items.size).toBe(0);
  });

  it('while a chat is unknown after a start nothing is written and the stored draft is not lost', async () => {
    const w = world({ 'chats/a.md': 'unknown' });
    w.storage.items.set(onDisk(chat), 'stored');
    const drafts = w.start();
    await settle();
    expect(drafts.text(chat)).toBe('stored');
    drafts.set(chat, 'stored and more');
    await settle();
    expect(w.storage.items.get(onDisk(chat))).toBe('stored');
    w.states['chats/a.md'] = 'open';
    drafts.recheckAll();
    await settle();
    expect(w.storage.items.get(onDisk(chat))).toBe('stored and more');
  });

  it('a question that fails counts as unknown', async () => {
    const storage = memoryStorage();
    storage.items.set(onDisk(chat), 'stored');
    const drafts = new DraftStore({ storage, privacyOf: () => Promise.reject(new Error('main gone')) });
    await settle();
    expect([drafts.text(chat), storage.items.get(onDisk(chat))]).toEqual(['stored', 'stored']);
  });

  it('a deleted chat leaves no draft on the disk, whether it was stored before or typed in this run', async () => {
    const w = world({ 'chats/a.md': 'gone' });
    w.storage.items.set(onDisk(chat), 'stored');
    const drafts = w.start();
    drafts.set(other, 'typed');
    await settle();
    expect(drafts.text(chat)).toBe('');
    expect([...w.storage.items]).toEqual([[onDisk(other), 'typed']]);
    w.states['chats/b.md'] = 'gone';
    drafts.recheckAll();
    await settle();
    expect(w.storage.items.size).toBe(0);
    expect(drafts.text(other)).toBe('typed');
  });

  it('a chat without an id is written only while it is known to be a new one, and asked for once it has its id', async () => {
    const w = world({ 'chats/a.md': 'private' });
    const drafts = w.start();
    const fresh = conversationKeyOf('t.pia', null, 'w', 7);
    drafts.set(fresh, 'nobody knows yet');
    expect(w.storage.items.size).toBe(0);
    let isNew = true;
    drafts.unlessSent(() => isNew);
    drafts.set(fresh, 'first words');
    expect(w.storage.items.get(onDisk(fresh))).toBe('first words');
    isNew = false;
    drafts.set(fresh, 'meanwhile');
    expect(w.storage.items.get(onDisk(fresh))).toBe('first words');
    drafts.move(fresh, chat);
    await settle();
    expect(w.asked).toEqual([chat]);
    expect(w.storage.items.size).toBe(0);
    expect(drafts.text(chat)).toBe('meanwhile');
  });

  it('a draft too big, or one the storage refuses, stays in memory; the others are still written', async () => {
    const w = world({}, memoryStorage(100));
    const drafts = w.start();
    drafts.set(chat, 'x'.repeat(DRAFT_MAX_CHARS + 1));
    drafts.set(other, 'short');
    await settle();
    expect(drafts.text(chat)).toHaveLength(DRAFT_MAX_CHARS + 1);
    drafts.set(chat, 'y'.repeat(200));
    expect([...w.storage.items]).toEqual([[onDisk(other), 'short']]);
  });
});
