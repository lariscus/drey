import { describe, expect, it } from 'vitest';
import { DRAFT_MAX_CHARS, DRAFT_PREFIX } from './draft-disk';
import { memoryStorage } from './draft-storage-fake';
import { chatThread, settle, world } from './draft-world';
import { conversationKeyOf } from './drafts';
import { conversationKeyOn } from './place';

const A = conversationKeyOf('t.p', 'a.md', '');

describe('words typed while a chat is being opened (D-293)', () => {
  it('are never written, go into the chat that opens behind its own draft, and stay off the disk where it is private', async () => {
    for (const state of ['private', 'open'] as const) {
      const w = world({ 'a.md': state });
      w.drafts.set(A, 'kept before');
      await settle();
      w.targets.select('t.p');
      w.type('about the diary');
      await settle();
      expect(w.stored()).not.toContain('about the diary');
      w.reads[0]!.resolve(chatThread('a.md'));
      await settle();
      expect(w.shown()).toBe('kept before\n\nabout the diary');
      expect(w.stored()).toEqual(state === 'open' ? ['kept before\n\nabout the diary'] : []);
    }
  });

  it('are the new chat’s once the read says there is none yet, and written then', async () => {
    const w = world();
    w.targets.select('t.p');
    w.type('first words');
    w.reads[0]!.resolve(chatThread(null));
    await settle();
    expect([w.shown(), w.stored()]).toEqual(['first words', ['first words']]);
  });

  it('a failed read is no new chat, thrown or said by the target: the words wait in memory until a read succeeds', async () => {
    for (const fail of [(w: ReturnType<typeof world>) => w.reads[0]!.reject(), (w: ReturnType<typeof world>) => w.reads[0]!.resolve(chatThread(null, { unread: true }))]) {
      const w = world({ 'a.md': 'private' });
      w.targets.select('t.p');
      w.type('one');
      fail(w);
      await settle();
      expect(w.shown()).toBe('one');
      w.type('one two');
      w.change();
      w.reads[1]!.resolve(chatThread('a.md'));
      await settle();
      expect([w.shown(), w.drafts.text(A), w.stored()]).toEqual(['one two', 'one two', []]);
    }
  });

  it('a known chat whose thread cannot be read again keeps its key', async () => {
    const w = world({ 'a.md': 'private' });
    w.targets.select('t.p');
    w.reads[0]!.resolve(chatThread('a.md'));
    await settle();
    w.change();
    w.reads[1]!.resolve(chatThread(null, { unread: true }));
    await settle();
    expect(conversationKeyOn(w.targets)).toBe(A);
    w.type('about what she read');
    await settle();
    expect(w.stored()).toEqual([]);
  });

  it('go to the chat of the topic they were typed on, also when another topic was asked for meanwhile', async () => {
    const w = world({ 'a.md': 'private' });
    w.targets.select('t.p', 'T-1');
    w.type('for ticket one');
    w.targets.select('t.p', 'T-2');
    expect(w.shown()).toBe('');
    w.reads[1]!.resolve(chatThread('b.md'));
    await settle();
    w.reads[0]!.resolve(chatThread('a.md'));
    await settle();
    expect([w.drafts.text(A), w.drafts.text(conversationKeyOf('t.p', 'b.md', '')), w.stored()]).toEqual(['for ticket one', '', []]);
  });

  it('a chat opened by name is that chat from the first moment, and when its read fails', async () => {
    const w = world({ 'a.md': 'private' });
    const opening = w.targets.openChat('t.p', 'T-1', 'a.md');
    expect(conversationKeyOn(w.targets)).toBe(A);
    w.type('to the named chat');
    w.reads[0]!.resolve(chatThread('newest.md'));
    await settle();
    expect(conversationKeyOn(w.targets)).toBe(A);
    w.reads[1]!.resolve(chatThread('a.md'));
    await opening;
    await settle();
    expect([w.shown(), w.stored()]).toEqual(['to the named chat', []]);
    const f = world();
    const failing = f.targets.openChat('t.p', 'T-1', 'a.md');
    f.reads[0]!.reject();
    await settle();
    f.reads[1]!.reject();
    await failing;
    expect(conversationKeyOn(f.targets)).toBe(A);
  });
});

describe('a new chat whose first turn ends while another target is on screen (D-293)', () => {
  it('its words go to the chat it became; with no chat named by the turn they stay in memory', async () => {
    const ends: [string, (w: ReturnType<typeof world>) => void, readonly string[]][] = [
      ['a private chat', (w) => w.reads[1]!.resolve(chatThread('a.md')), []],
      ['nobody knows', (w) => w.reads[1]!.reject(), []],
    ];
    for (const [name, end, stored] of ends) {
      const w = world({ 'a.md': 'private' });
      w.targets.select('t.p');
      w.reads[0]!.resolve(chatThread(null));
      await settle();
      const fresh = conversationKeyOn(w.targets);
      const sending = w.targets.send('hello');
      await settle();
      w.type('next question');
      w.targets.select('t.other');
      await settle();
      expect([name, w.stored()]).toEqual([name, []]);
      end(w);
      await sending;
      await settle();
      expect([name, w.stored()]).toEqual([name, stored]);
      expect([name, w.drafts.text(name === 'a private chat' ? A : fresh)]).toEqual([name, 'next question']);
      // The hold is over: the next new chat's words are written again, unless it goes on with the one nobody knows of.
      w.targets.select('t.p');
      await w.targets.newThread();
      w.type('later');
      expect([name, w.stored().includes('later')]).toEqual([name, name === 'a private chat']);
    }
  });
});

describe('a new chat left unsent is found again after a restart (D-293)', () => {
  /** What earlier runs left: `texts`, each in a new chat of its own on `topic`. */
  function left(storage: ReturnType<typeof memoryStorage>, topic: string, ...texts: string[]): void {
    texts.forEach((text, no) => storage.items.set(`${DRAFT_PREFIX}t.p|new|${topic}|${no + 1}`, text));
  }

  it('the next new chat of the same target and topic takes all of them, oldest first; nothing else stays on disk', async () => {
    const storage = memoryStorage();
    left(storage, 'T-1', 'one', 'two');
    left(storage, 'T-2', 'elsewhere');
    const w = world({}, storage);
    w.targets.select('t.p', 'T-1');
    w.reads[0]!.resolve(chatThread('a.md'));
    await settle();
    expect(w.shown()).toBe('');
    await w.targets.newThread();
    expect(w.shown()).toBe('one\n\ntwo');
    expect(w.stored().sort()).toEqual(['elsewhere', 'one\n\ntwo']);
    await w.targets.newThread();
    expect(w.shown()).toBe('one\n\ntwo'); // New chat while they wait unsent is that chat
  });

  it('what is more than one stored draft holds waits for the next new chat', async () => {
    const storage = memoryStorage();
    const big = 'x'.repeat(DRAFT_MAX_CHARS - 10);
    left(storage, 'T-1', big, 'the second one');
    const w = world({}, storage);
    w.targets.select('t.p', 'T-1');
    w.reads[0]!.resolve(chatThread(null));
    await settle();
    expect(w.shown()).toBe(big);
    expect(w.stored()).toHaveLength(2);
    w.type(''); // sent
    await w.targets.newThread();
    expect(w.shown()).toBe('the second one');
  });

  it('a new chat looked for them once: what did not fit then is not put under what he types later', async () => {
    const storage = memoryStorage();
    const old = 'x'.repeat(DRAFT_MAX_CHARS - 10);
    storage.items.set(`${DRAFT_PREFIX}t.p|new|day|3`, old);
    const w = world({}, storage);
    w.targets.select('t.p');
    w.type('typed before the read came');
    w.reads[0]!.resolve(chatThread(null));
    await settle();
    w.type('short');
    w.targets.select('t.other');
    w.targets.select('t.p');
    await settle();
    expect([w.shown(), w.stored().sort()]).toEqual(['short', ['short', old].sort()]);
    w.type(''); // sent
    await w.targets.newThread();
    expect(w.shown()).toBe(old);
  });

  it('a new chat bound to a document takes only the words of one bound to the same', async () => {
    const storage = memoryStorage();
    const first = world({}, storage);
    first.targets.select('t.p');
    for (const boundTo of ['v1::a.md', undefined]) {
      Object.assign(first.fresh, { boundTo });
      await first.targets.newThread();
      first.type(`about ${boundTo ?? 'nothing'}`);
    }
    first.watch.destroy();
    const w = world({}, storage);
    w.targets.select('t.p');
    const found: string[] = [];
    for (const boundTo of ['v1::b.md', 'v1::a.md', undefined]) {
      Object.assign(w.fresh, { boundTo });
      await w.targets.newThread();
      found.push(w.shown());
    }
    expect(found).toEqual(['', 'about v1::a.md', 'about nothing']);
  });

  it('a draft of an earlier version of the key is taken too', async () => {
    const storage = memoryStorage();
    storage.items.set(`${DRAFT_PREFIX}t.p|new|day|3`, 'old');
    const w = world({}, storage);
    w.targets.select('t.p');
    w.reads[0]!.resolve(chatThread(null));
    await settle();
    expect([w.shown(), w.stored()]).toEqual(['old', ['old']]);
  });
});
