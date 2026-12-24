import { describe, expect, it } from 'vitest';
import { VaultChatNoteStore } from './vault-chat-note-store';
import { parseChatNote, type ChatNoteTurn } from '../chat-note';

/**
 * D-313 and its reviews: a restart cuts a chat note only while the note from that index is exactly what the caller
 * showed. Split out of `vault-chat-note-store.spec.ts`, which holds the store's other behaviour.
 */
async function storeWithNote() {
  const files = new Map<string, string>();
  const store = new VaultChatNoteStore({
    read: async (path: string) => files.get(path) ?? Promise.reject(new Error(`missing: ${path}`)),
    writeAnnounced: async (path: string, content: string) => (files.set(path, content), 0),
    listMarkdownFiles: async () => [...files.keys()],
    now: () => new Date(2026, 8, 13, 14, 32, 0),
  });
  const path = await store.create({ text: 'Nuts question', provider: 'zai-glm', model: 'glm-4.7' });
  return { vault: { files }, store, path };
}

const turn = (role: ChatNoteTurn['role'], text: string): ChatNoteTurn => ({
  role,
  at: '2026-09-13T14:32:10',
  meta: {},
  text,
  attachments: [],
  tool: [],
  context: [],
  contextStatus: null,
  start: 0,
});
const userTurn = turn('user', 'What is this?');
const answer = (text: string): ChatNoteTurn => turn('assistant', text);

describe('VaultChatNoteStore — a restart against what was shown (D-313)', () => {
  it('D-313: a restart that names what it shows cuts only while that stands from that place; moved, it cuts nothing', async () => {
    const { vault, store, path } = await storeWithNote();
    await store.append(path, userTurn);
    await store.append(path, answer('Because.'));
    await store.append(path, { ...userTurn, text: 'second' });
    await store.append(path, answer('Again.'));
    // The window drew `second` at index 2; then a sync put an exchange before it: index 2 is another message now,
    // and a cut by position alone would take that exchange too.
    const raw = vault.files.get(path)!;
    const [first, , third] = parseChatNote(raw).turns;
    const edited = raw.slice(0, third!.start) + raw.slice(first!.start, third!.start) + raw.slice(third!.start);
    vault.files.set(path, edited);
    expect(parseChatNote(edited).turns.map((turn) => turn.text)).toEqual(['What is this?', 'Because.', 'What is this?', 'Because.', 'second', 'Again.']);
    expect(await store.truncateFrom(path, 2, ['second', 'Again.'])).toBe('moved');
    expect(vault.files.get(path)).toBe(edited);
    expect(await store.truncateFrom(path, 4, ['second', 'Again.'])).toBe('cut');
    expect(parseChatNote(vault.files.get(path)!).turns.map((turn) => turn.text)).toEqual(['What is this?', 'Because.', 'What is this?', 'Because.']);
  });

  it("D-313's review: turns put after what was shown are not cut by a restart of an earlier message", async () => {
    const { vault, store, path } = await storeWithNote();
    await store.append(path, userTurn);
    await store.append(path, answer('Because.'));
    const shown = ['What is this?', 'Because.'];
    // Another window answered a further message meanwhile; this one still shows two turns.
    await store.append(path, { ...userTurn, text: 'later' });
    await store.append(path, answer('Later answer.'));
    const before = vault.files.get(path);
    expect(await store.truncateFrom(path, 0, shown)).toBe('moved');
    expect(vault.files.get(path)).toBe(before);
    expect(await store.truncateFrom(path, 0, [...shown, 'later', 'Later answer.'])).toBe('cut');
    expect(parseChatNote(vault.files.get(path)!).turns).toHaveLength(0);
  });

  it("D-313's review: an exchange put in front with the same words as the shown message does not pass", async () => {
    const { vault, store, path } = await storeWithNote();
    await store.append(path, { ...userTurn, text: 'again?' });
    await store.append(path, answer('Second answer.'));
    // The window shows `again?` at index 0 with its answer; a sync puts an exchange of the same question in front.
    const raw = vault.files.get(path)!;
    const [first] = parseChatNote(raw).turns;
    const exchange = raw.slice(first!.start);
    const edited = raw.slice(0, first!.start) + exchange.replace('Second answer.', 'First answer.') + exchange;
    vault.files.set(path, edited);
    expect(parseChatNote(edited).turns.map((turn) => turn.text)).toEqual(['again?', 'First answer.', 'again?', 'Second answer.']);
    expect(await store.truncateFrom(path, 0, ['again?', 'Second answer.'])).toBe('moved');
    expect(vault.files.get(path)).toBe(edited);
  });
});
