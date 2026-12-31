import { describe, expect, it } from 'vitest';
import type { ChatNoteTurn, ChatToolEntry, ChatTurnMeta } from '../shared/chat-note.js';
import { AwayFiles } from './away-files';

const CHAT = 'chats/trip.md';
const turn = (role: ChatNoteTurn['role'], text: string, meta: ChatTurnMeta = {}, more: Partial<ChatNoteTurn> = {}): ChatNoteTurn => ({ role, at: null, meta, text, attachments: [], tool: [], context: [], contextStatus: null, start: 0, ...more });
const atDesk = (text: string, tool: ChatToolEntry[] = []): ChatNoteTurn => turn('assistant', text, {}, { tool });
const onPhone = (text: string): ChatNoteTurn => turn('assistant', text, { away: true });

/** The disk: each file by its vault and path, and what is odd about it. */
const FILES: Readonly<Record<string, { readonly closed?: true; readonly linked?: true; readonly real?: string; readonly large?: true }>> = {
  'v1 Travel/map.png': {},
  'v1 Travel/Crete.ics': {},
  'v1 Travel/plan b.pdf': {},
  'v1 Travel/big.docx': { large: true },
  'v1 Travel/notes.md': {},
  'v1 Travel/copy.pdf': { linked: true },
  'v1 Travel/key.png': { real: 'Keys/key.txt' },
  'v1 Salary/pay.pdf': {},
  'v1 Closed/deny.pdf': { closed: true },
  'v1 chats/attachments/Ticket.pdf': {},
  'v2 docs/spec.xlsx': {},
};

const files = new AwayFiles({
  vaults: async () => ['v1', 'v2'],
  judge: async (path, { vaultId }) => {
    const file = FILES[`${vaultId} ${path}`];
    return { closed: file === undefined || file.closed === true ? 'Error: no' : null, private: false };
  },
  landing: async (path, vaultId) => {
    const file = FILES[`${vaultId} ${path}`]!;
    return file.linked === true ? Promise.reject(new Error('a second name')) : (file.real ?? path);
  },
  list: async (vaultId) => Object.keys(FILES).filter((key) => key.startsWith(`${vaultId} `)).map((key) => key.slice(3)),
  load: async (path, vaultId) => (FILES[`${vaultId} ${path}`]!.large === true ? null : new TextEncoder().encode(path)),
});
const namesIn = async (...turns: ChatNoteTurn[]): Promise<string[][]> => (await files.of(CHAT, turns)).map((list) => list.map(({ kind, name }) => `${kind} ${name}`));

describe('the files of a chat a page outside Drey may open', () => {
  it('are those a desk answer shows, links, names or made, each once', async () => {
    const made: ChatToolEntry = { kind: 'written', path: 'Travel/Crete.ics', sections: [], vault: 'v1', created: true };
    const text = 'See ![The map](Travel/map.png), [the plan](<Travel/plan b.pdf>), [[spec.xlsx|the numbers]] and v2:docs/spec.xlsx.';
    expect(await files.of(CHAT, [atDesk(text, [made])])).toEqual([[
      expect.objectContaining({ kind: 'picture', name: 'map.png', refs: ['Travel/map.png'] }),
      expect.objectContaining({ kind: 'file', name: 'plan b.pdf', refs: ['Travel/plan b.pdf'] }),
      expect.objectContaining({ kind: 'file', name: 'spec.xlsx', refs: ['spec.xlsx'] }),
      expect.objectContaining({ kind: 'file', name: 'Crete.ics', refs: [] }),
    ]]);
  });

  it('are found by a bare name, also between backticks and at the end of a sentence', async () => {
    expect(await namesIn(atDesk('Read `plan b.pdf` first. The dates are in Crete.ics.'))).toEqual([['file plan b.pdf', 'file Crete.ics']]);
  });

  it.each([
    ['a note', '[[notes.md]] and Travel/notes.md'],
    ['a file of a closed folder', '![[Closed/deny.pdf]]'],
    ['a file with a second name on the disk', '[[Travel/copy.pdf]]'],
    ['a picture that is a link to something else', '![[Travel/key.png]]'],
    ['a path out of the workspace', '![x](../../outside.png) and [y](file:///C:/x.pdf)'],
    ['an address on the web', '![x](https://example.com/Travel/map.png)'],
    ['what a code block shows', '```\nTravel/Crete.ics\n![[Travel/map.png]]\n```'],
  ])('are never %s', async (_what, text) => {
    expect(await namesIn(atDesk(text))).toEqual([[]]);
  });

  it('are not what an answer to the phone names by itself, but what a desk answer named before', async () => {
    expect(await namesIn(atDesk('![[Travel/map.png]]'), turn('user', 'Write [[Salary/pay.pdf]]', { away: true }), onPhone('![[Salary/pay.pdf]] ![[map.png]]'))).toEqual([['picture map.png'], [], ['picture map.png']]);
  });

  it('are the PDFs he sent from the phone, not what he attached at the desk', async () => {
    const attachments = [{ kind: 'note' as const, path: 'chats/attachments/Ticket.pdf', vaultId: 'v1' }];
    expect(await namesIn(turn('user', 'Read it', { away: true }, { attachments }), turn('user', 'And this', {}, { attachments: [{ kind: 'note', path: 'Salary/pay.pdf' }] }))).toEqual([['file Ticket.pdf'], []]);
  });

  it('are given by their id alone, with their type, and not when they are too large', async () => {
    const turns = [atDesk('[[Crete.ics]] [[big.docx]]')];
    const [calendar, big] = (await files.of(CHAT, turns))[0]!;
    expect(await files.open(CHAT, turns, calendar!.id)).toEqual({ kind: 'file', name: 'Crete.ics', mime: 'text/calendar', data: Buffer.from('Travel/Crete.ics').toString('base64') });
    expect(await files.open(CHAT, turns, big!.id)).toEqual({ kind: 'large' });
    expect(await files.open(CHAT, [atDesk('Nothing')], calendar!.id)).toBeNull();
    expect(await files.open(CHAT, turns, 'Travel/Crete.ics')).toBeNull();
  });
});
