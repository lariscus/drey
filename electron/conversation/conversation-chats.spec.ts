import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ChatNoteConversation, ChatNoteStore, ResponderImpl } from '../../shared/conversation';
import { ANNOTATE_TIMEOUT_MS, ConversationChats } from './conversation-chats';

/** req-945 (ADR-0133): the base serves the chat notes and asks the owning responder for its annotations. */

const VIEW = { id: 'chats/a.md', title: 'A', turns: [] } as unknown as ChatNoteConversation;
const MANIFEST = {
  identityTokens: 1,
  standingTokens: 2,
  conversationTokens: 3,
  conversationTurns: 1,
  droppedTurns: 0,
  turnTokens: 4,
  totalTokens: 10,
  budgetTokens: 100,
  costUsd: null,
  local: true,
  toolsOffered: 2,
  toolsCalled: ['vault_read'],
};

function chats(annotate?: ResponderImpl['annotations']) {
  const calls: string[] = [];
  const store = {
    list: () => Promise.resolve([{ id: 'chats/a.md', title: 'A', updated: null }]),
    read: (id: string) => (calls.push(`read ${id}`), Promise.resolve(VIEW)),
    truncateFrom: (id: string, index: number, shown?: readonly string[]) => (calls.push(`truncate ${id} ${index} ${shown?.join('|')}`), Promise.resolve('cut')),
  } as unknown as ChatNoteStore;
  const responders: Record<string, ResponderImpl> = {
    assistant: { id: 'assistant', respond: () => Promise.resolve({ text: '' }), ...(annotate === undefined ? {} : { annotations: annotate }) },
  };
  const log = vi.fn();
  const holds = (id: string) => Promise.resolve(id.startsWith('chats/') && id.endsWith('.md'));
  return { value: new ConversationChats({ store, holds, responder: (id) => responders[id], log }), calls, log };
}

describe('ConversationChats (req-945)', () => {
  afterEach(() => vi.useRealTimers());

  it('lists, reads and truncates through the store, which holds every id to the chats folder', async () => {
    const { value, calls } = chats();
    expect(await value.list()).toEqual([{ id: 'chats/a.md', title: 'A', updated: null }]);
    expect(await value.read('chats/a.md')).toBe(VIEW);
    // D-313: the words of every turn shown from there ride to the store, which cuts only while the note still holds them.
    expect(await value.truncate('chats/a.md', 2, ['Why?', 'Because.'])).toBe('cut');
    expect(calls).toEqual(['read chats/a.md', 'truncate chats/a.md 2 Why?|Because.']);
  });

  it('asks only the responder named, without reading the note for it, and takes what parses', async () => {
    const asked: unknown[] = [];
    const { value, calls } = chats((conversation) => (asked.push(conversation), Promise.resolve({ manifests: { '2026-12-14 10:00': MANIFEST, bad: { costUsd: 'free' } }, extra: 1 })));
    expect(await value.annotations('assistant', 'chats/a.md')).toEqual({ manifests: { '2026-12-14 10:00': MANIFEST } });
    expect(asked).toEqual([{ id: 'chats/a.md' }]);
    expect(calls).toEqual([]);
    expect(await value.annotations('tickets.pia', 'chats/a.md')).toBeNull();
  });

  it('review of commit 1: an id outside the chats folder is refused before the responder is asked, without a log line', async () => {
    const asked: unknown[] = [];
    const { value, log } = chats((conversation) => (asked.push(conversation), Promise.resolve({ manifests: {} })));
    expect(await value.annotations('assistant', 'notes/secret.md')).toBeNull();
    expect(await value.annotations('assistant', 'x.md')).toBeNull();
    expect(asked).toEqual([]);
    expect(log).not.toHaveBeenCalled();
  });

  it('a responder without annotations, a throwing one and a malformed answer leave the chat without them', async () => {
    expect(await chats().value.annotations('assistant', 'chats/a.md')).toBeNull();
    const throwing = chats(() => Promise.reject(new Error('down')));
    expect(await throwing.value.annotations('assistant', 'chats/a.md')).toBeNull();
    expect(throwing.log).toHaveBeenCalledWith(expect.stringContaining('down'));
    expect(await chats(() => Promise.resolve('manifests')).value.annotations('assistant', 'chats/a.md')).toBeNull();
  });

  it('a slow responder never holds the answer past the timeout', async () => {
    vi.useFakeTimers();
    const { value } = chats(() => new Promise(() => undefined));
    const answer = value.annotations('assistant', 'chats/a.md');
    await vi.advanceTimersByTimeAsync(ANNOTATE_TIMEOUT_MS);
    expect(await answer).toBeNull();
  });
});
