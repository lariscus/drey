import { describe, expect, it } from 'vitest';
import { openingOf, workOf } from './draft-key';
import { conversationKeyOf, DraftStore } from './drafts';

describe('a draft per conversation (req-585, K4)', () => {
  it('keeps each chat\'s own draft and tells when one changed', () => {
    const drafts = new DraftStore();
    let heard = 0;
    drafts.onChange(() => (heard += 1));
    const a = conversationKeyOf('model', 'chats/a.md', 'v1::a.md');
    const b = conversationKeyOf('model', 'chats/b.md', 'v1::b.md');
    drafts.set(a, 'Put the 200 MB limit');
    drafts.set(b, 'other');
    drafts.set(b, 'other');
    expect(drafts.text(a)).toBe('Put the 200 MB limit');
    expect(drafts.text(b)).toBe('other');
    expect(heard).toBe(2);
    drafts.set(a, '');
    expect(drafts.text(a)).toBe('');
  });

  it('moving words puts them behind the draft that waits there, once: the place they came from is empty', () => {
    const drafts = new DraftStore();
    const fresh = conversationKeyOf('model', null, 'v1::a.md', 4);
    const named = conversationKeyOf('model', 'chats/new.md', '');
    drafts.set(named, 'waiting');
    drafts.set(fresh, 'next question');
    drafts.move(fresh, named);
    drafts.move(fresh, named);
    expect([drafts.text(named), drafts.text(fresh)]).toEqual(['waiting\n\nnext question', '']);
  });

  it('a separator in what a new chat is about does not change what its key names', () => {
    const key = conversationKeyOf('model', null, 'v1::a|b%.md', 4);
    expect([openingOf(key), workOf(key) === workOf(conversationKeyOf('model', null, 'v1::a', 4))]).toEqual([4, false]);
  });
});
