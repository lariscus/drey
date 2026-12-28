import { describe, expect, it } from 'vitest';
import { parseChatNote } from '../../../shared/conversation';
import { ThingChats, waitsForOwner } from './thing-chats';

const head = (about?: string): string => `---\nkind: chat\n${about === undefined ? '' : `about: "${about}"\n`}---\n`;
const QUESTION = '\n## User\n\nQ\n\n## Assistant\n<!-- drey: {"questions":[{"q":"Which?","options":["A","B"]}]} -->\n\nWell.\n';

function setUp(notes: Record<string, string>) {
  const files = new Map(Object.entries(notes));
  const read: string[] = [];
  const shown: unknown[] = [];
  const chats = new ThingChats({
    store: {
      list: async () => [...files].map(([id, text]) => ({ id, title: id, updated: null, ...(parseChatNote(text).frontmatter.about === undefined ? {} : { about: parseChatNote(text).frontmatter.about! }) })),
      read: async (id) => {
        read.push(id);
        const text = files.get(id);
        return text === undefined ? Promise.reject(new Error('gone')) : { ...parseChatNote(text), meta: { id, title: id, updated: null } };
      },
    },
    home: async () => ({ vaultId: 'v1', chatsDir: 'notes/chats' }),
    show: (...args) => void shown.push(args),
    showDay: (windowId) => void shown.push(['day', windowId]),
  });
  let told = 0;
  chats.onWaiting(() => told++);
  return { files, read, shown, chats, told: () => told };
}

describe('the chats of the things of an ability', () => {
  it('name the things in whose chats a question waits, each ability its own', async () => {
    const { chats, read, shown } = setUp({ 'notes/chats/a.md': head('demo::1') + QUESTION, 'notes/chats/b.md': head('demo::2'), 'notes/chats/c.md': head('other::3') + QUESTION, 'notes/chats/d.md': head() + QUESTION });
    expect([await chats.waiting('demo'), await chats.waiting('other')]).toEqual([['1'], ['3']]);
    expect(read).toEqual(['notes/chats/a.md', 'notes/chats/b.md', 'notes/chats/c.md']);
    chats.open('demo', '1', 4);
    expect(shown).toEqual([[4, { ability: 'demo', id: '1' }]]);
  });

  it('read a changed chat alone, and look past what is no chat', async () => {
    const { chats, files, read, told } = setUp({ 'notes/chats/a.md': head('demo::1') + QUESTION, 'notes/chats/b.md': head('demo::2') });
    await chats.waiting('demo');
    read.length = 0;
    await chats.changed({ kind: 'write', vaultId: 'v1', path: 'notes/x.md' });
    await chats.changed({ kind: 'write', vaultId: 'v2', path: 'notes/chats/b.md' });
    expect(told()).toBe(0);
    files.set('notes/chats/a.md', `${files.get('notes/chats/a.md')}\n## User\n\nA.\n`);
    await chats.changed({ kind: 'write', vaultId: 'v1', path: 'notes/chats/a.md' });
    expect([await chats.waiting('demo'), read, told()]).toEqual([[], ['notes/chats/a.md'], 1]);
  });

  it('are all read again after a deletion, a move of their folder, and a refresh', async () => {
    const { chats, files } = setUp({ 'notes/chats/a.md': head('demo::1') + QUESTION });
    await chats.waiting('demo');
    files.clear();
    await chats.changed({ kind: 'delete', vaultId: 'v1', path: 'notes/chats/a.md' });
    expect(await chats.waiting('demo')).toEqual([]);
    files.set('notes/chats/b.md', head('demo::2') + QUESTION);
    await chats.changed({ kind: 'rename', vaultId: 'v1', path: 'notes', from: { vaultId: 'v1', path: 'old' } });
    expect(await chats.waiting('demo')).toEqual(['2']);
    files.set('notes/chats/c.md', head('demo::3') + QUESTION);
    await chats.changed({ kind: 'refresh' });
    expect(await chats.waiting('demo')).toEqual(['2', '3']);
  });

  it('a question waits also under what she said unasked since', () => {
    expect(waitsForOwner([{ role: 'assistant', meta: { questions: [{ q: 'Which?', options: ['A'] }] }, tool: [] }, { role: 'assistant', meta: { news: [{ ability: 'demo', id: '1', why: 'waits' }] }, tool: [] }])).toBe(true);
  });

  it.each([['open', true], ['running', false], ['done', false]] as const)('a card that is %s waits: %s', (state, waits) => {
    expect(waitsForOwner([{ role: 'assistant', meta: {}, tool: [{ kind: 'card', state } as never] }, { role: 'user', meta: {}, tool: [] }])).toBe(waits);
  });
});
