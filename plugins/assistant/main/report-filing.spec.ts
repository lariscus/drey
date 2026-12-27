import { describe, expect, it } from 'vitest';
import { parseChatNote } from '../../../shared/conversation';
import { VaultChatNoteStore } from '../../../shared/conversation/vault-store';
import type { FilingPlace, FilingReads, FilingState, NoteFilingApi } from '../../../shared/plugin-api';
import type { ChatNoteTurn, ChatReportEntry } from '../shared/chat-note';
import { ReportFiling } from './report-filing';

const TEXT = '# Models\n\nUp to 14B fits.';
const LONG = '## Why oaks\n\nBecause.';
const NOTHING = { private: false, foreign: [] };
const turn = (role: ChatNoteTurn['role'], text: string, tool: ChatNoteTurn['tool'] = []): ChatNoteTurn => ({ role, at: '2026-12-26T10:00:00', meta: {}, text, attachments: [], tool, context: [], contextStatus: null, start: 0 });
const report: ChatReportEntry = { kind: 'report', id: 'r-1', vault: 'v', path: 'Research/Models.md', why: 'Fits.', text: TEXT, state: 'open' };

async function world(notes: Record<string, string> = {}) {
  const files = new Map<string, string>();
  const vault = new Map(Object.entries(notes));
  const broken = { chat: false };
  const store = new VaultChatNoteStore({
    read: async (path) => files.get(path) ?? Promise.reject(new Error(`missing ${path}`)),
    writeAnnounced: async (path, content) => (broken.chat ? Promise.reject(new Error('locked')) : void files.set(path, content)),
    listMarkdownFiles: async () => [...files.keys()],
  });
  const chat = await store.create({ text: 'q', provider: 'p', model: null });
  await store.append(chat, turn('user', 'Write it.'));
  await store.append(chat, turn('assistant', 'In short.', [report]));
  await store.append(chat, turn('user', 'Why oaks?'));
  await store.append(chat, turn('assistant', LONG));
  const reads: { now: FilingReads } = { now: { mayReadPrivate: false, ...NOTHING } };
  const stateOf = ({ path }: FilingPlace): FilingState => (path.startsWith('closed/') ? 'closed' : vault.has(path) ? 'taken' : 'free');
  const filing: NoteFilingApi = {
    folders: async () => ['', 'Garden', 'Research'].map((path) => ({ vaultId: 'v', vault: 'Notes', path })),
    check: async (place) => stateOf(place),
    create: async ({ path }, text) => (vault.set(path, text), { ok: true, path }),
    append: async ({ path }, text) => {
      const before = vault.get(path)!;
      vault.set(path, `${before}\n${text}`);
      return { ok: true, path, step: { step: 's1', before, after: vault.get(path)! } };
    },
  };
  const desk = (): ReportFiling => new ReportFiling({ store, filing, readsOf: async () => reads.now, activeVaultId: async () => 'v', untitled: () => 'Report', log: () => undefined });
  const at = { chat, at: { id: 'r-1' } };
  return { filing, vault, broken, reads, at, chat, desk, file: (path: string, extra = {}) => desk().file({ ...at, place: { vaultId: 'v', path }, add: false, told: NOTHING, ...extra }), turns: () => parseChatNote(files.get(chat)!).turns };
}

describe('filing a report from its card', () => {
  it('shows the folder and the reason of the model, the folders, and what was read', async () => {
    const w = await world();
    w.reads.now = { mayReadPrivate: true, private: true, foreign: ['Web search'] };
    expect(await w.desk().look(w.at, null)).toMatchObject({ place: { path: 'Research/Models.md' }, why: 'Fits.', private: true, foreign: ['Web search'], folders: [{ path: '' }, { path: 'Garden' }, { path: 'Research' }] });
  });

  it('hours later, after a restart, the text goes where he says, and the chat keeps only the place', async () => {
    const w = await world();
    expect(await w.file('Garden/Models.md')).toEqual({ kind: 'filed', place: { vaultId: 'v', path: 'Garden/Models.md' }, added: false });
    expect(w.vault.get('Garden/Models.md')).toBe(TEXT);
    expect(w.turns()[1]).toMatchObject({ tool: [{ kind: 'report', state: 'filed', path: 'Garden/Models.md' }] });
    expect(JSON.stringify(w.turns())).not.toContain('Up to 14B');
    expect(await w.file('Garden/Models 2.md')).toEqual({ kind: 'gone' });
    expect(w.vault.size).toBe(1);
  });

  it('a double click files once', async () => {
    const w = await world();
    const desk = w.desk();
    const click = () => desk.file({ ...w.at, place: { vaultId: 'v', path: 'a.md' }, add: false, told: NOTHING });
    expect((await Promise.all([click(), click()])).map(({ kind }) => kind)).toEqual(['filed', 'gone']);
  });

  it('a note that came to the name meanwhile is told, not replaced; added to it, its step stands in the chat', async () => {
    const w = await world({ 'a.md': 'His.' });
    expect(await w.file('a.md')).toEqual({ kind: 'moved', state: 'taken' });
    expect(w.vault.get('a.md')).toBe('His.');
    expect(await w.file('a.md', { add: true })).toMatchObject({ kind: 'filed', added: true });
    expect(w.vault.get('a.md')).toBe(`His.\n${TEXT}`);
    expect(w.turns()[1]!.tool[1]).toMatchObject({ kind: 'written', path: 'a.md', vault: 'v', step: 's1', places: 2 });
  });

  it.each<[string, Partial<NoteFilingApi>, string]>([
    ['refused because the note has unsaved typing', { append: async () => ({ ok: false, error: 'x', unsaved: true }) }, 'unsaved'],
    ['added to the open tab alone', { append: async ({ path }) => ({ ok: true, path, unsaved: true }) }, 'filed'],
  ])('the chat keeps the text while the note does not hold it on disk: %s', async (_what, api, kind) => {
    const w = await world({ 'a.md': 'His.' });
    Object.assign(w.filing, api);
    expect(await w.file('a.md', { add: true })).toMatchObject({ kind });
    expect(w.turns()[1]!.tool[0]).toMatchObject({ state: 'open', text: TEXT });
  });

  it('a closed folder he names is told', async () => {
    const w = await world();
    expect(await w.file('closed/a.md')).toEqual({ kind: 'moved', state: 'closed' });
    expect(w.vault.size).toBe(0);
  });

  it('files nothing on a yes to a card that did not say what was read', async () => {
    const w = await world();
    w.reads.now = { mayReadPrivate: true, private: true, foreign: ['Web search'] };
    for (const said of [NOTHING, { private: true, foreign: [] }, { private: false, foreign: ['Web search'] }]) {
      expect(await w.file('a.md', { told: said })).toEqual({ kind: 'told', reads: { private: true, foreign: ['Web search'] } });
    }
    expect(w.vault.size).toBe(0);
    expect(await w.file('a.md', { told: { private: true, foreign: ['Web search'] } })).toMatchObject({ kind: 'filed' });
  });

  it('kept in the chat, the text stands in the answer once and no card asks again', async () => {
    const w = await world();
    expect(await w.desk().keep(w.at)).toBe(true);
    expect(w.turns()[1]!.text).toBe(`In short.\n\n${TEXT}`);
    expect(await w.desk().look(w.at, null)).toBeNull();
    expect(await w.desk().keep(w.at)).toBe(false);
  });

  it('says so when the note is written and the chat could not be told', async () => {
    const w = await world();
    w.broken.chat = true;
    expect(await w.file('a.md')).toMatchObject({ kind: 'filed', unrecorded: true });
  });

  it('an answer is offered beside the open note under a free name, and stays in the chat', async () => {
    const w = await world({ 'Garden/Why oaks.md': 'x' });
    const ref = { chat: w.chat, at: { turn: 3, text: LONG } };
    expect(await w.desk().look(ref, { vaultId: 'v', path: 'Garden/Beds.md' })).toMatchObject({ place: { path: 'Garden/Why oaks 2.md' } });
    expect(await w.desk().look(ref, null)).toMatchObject({ place: { path: 'Why oaks.md' } });
    expect(await w.desk().file({ ...ref, place: { vaultId: 'v', path: 'Why oaks.md' }, add: false, told: NOTHING })).toMatchObject({ kind: 'filed' });
    expect(w.turns()[3]).toMatchObject({ text: LONG, tool: [{ kind: 'report', state: 'filed', path: 'Why oaks.md' }] });
  });
});
