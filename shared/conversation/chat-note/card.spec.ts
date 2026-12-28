import { describe, expect, it } from 'vitest';
import { appendTurn, findCard, parseChatNote, setCard, type ChatCardEntry, type ChatNoteTurn, type ChatToolEntry } from './index';

const open: ChatCardEntry = {
  kind: 'card',
  ask: { id: 'a1', ability: 'demo', source: 'Demo', tool: 'plant', args: { what: 'an oak\n```\nand more' }, title: 'Plant', does: 'changes', outside: 'model', workspaceId: null, foreign: ['Mails'] },
  state: 'open',
};
const call: ChatToolEntry = { kind: 'call', id: 'c', name: 'look', arguments: '{}', done: { ability: 'demo', title: 'Look', brief: '3 trees', shows: ['t1'], files: [{ vaultId: 'v', path: 'a.md', of: 'name' }] } };
const turn = (role: ChatNoteTurn['role'], text: string, tool: ChatToolEntry[] = []): ChatNoteTurn => ({ role, at: '2026-12-28T10:00:00', meta: {}, text, attachments: [], tool, context: [], contextStatus: null, start: 0 });
const chat = (tool: ChatToolEntry[]): string => `${appendTurn(appendTurn('---\nkind: chat\n---\n', turn('user', 'Plant it.')), turn('assistant', 'Look below.', tool))}\nMine.\n`;
const read = (text: string) => parseChatNote(text).turns;

describe('what an ability leaves in a chat note', () => {
  it('reads back as it was written: the words beside a call, and the card with its whole input', () => {
    expect(read(chat([call, open]))[1]!.tool).toEqual([call, open]);
    expect(findCard(read(chat([open])), 'a1')).toEqual(open);
    expect(findCard(read(chat([open])), 'a2')).toBeNull();
  });

  it('a card goes on only from the state it is in, and all else of the note stays', () => {
    const running = setCard(chat([call, open]), { ...open, state: 'running' }, 'open')!;
    expect(read(running)[1]!.tool).toEqual([call, { ...open, state: 'running' }]);
    expect(running).toContain('\nMine.\n');
    expect(setCard(running, { ...open, state: 'running' }, 'open')).toBeNull();
    expect(findCard(read(setCard(running, { ...open, state: 'done', answer: 'ok' }, 'running')!), 'a1')).toMatchObject({ state: 'done', answer: 'ok' });
  });

  it('a mangled card is no card: a click must not run what nobody can read', () => {
    const broken = (from: string, to: string): unknown => findCard(read(chat([open]).replace(from, to)), 'a1');
    expect(broken('"does":"changes"', '"does":"reads"')).not.toBeNull();
    expect(broken('"does":"changes"', '"does":"nothing"')).toBeNull();
    expect(broken('"outside":"model"', '"outside":"nowhere"')).toBeNull();
    expect(broken('"foreign":["Mails"]', '"foreign":"Mails"')).toBeNull();
  });

  it('a file that cannot be read stands as one nobody can judge', () => {
    const entry = read(chat([call]).replace('"path":"a.md"', '"path":7'))[1]!.tool[0];
    expect(entry).toMatchObject({ done: { files: [{ vaultId: '', path: '' }] } });
  });
});
