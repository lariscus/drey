import { describe, expect, it } from 'vitest';
import { isNotInChatsFolder, NotAChatNoteError, NotInChatsFolderError, VaultChatNoteStore, type ChatNoteVaultPorts } from './vault-chat-note-store';
import { parseChatNote, type ChatNoteTurn } from '../chat-note';
import { CHAT_NOTE_STORE_ID } from '../chat-note-store';
import type { ConversationStore } from '../conversation-store';

/** Minimal in-memory vault and a settable clock: what the store's ports need. */
function fakeVault(initial: Record<string, string> = {}) {
  const files = new Map(Object.entries(initial));
  const written: string[] = [];
  const clock = { now: new Date(2026, 8, 13, 14, 32, 0) };
  const ports: ChatNoteVaultPorts = {
    read: async (path: string) => {
      const content = files.get(path);
      if (content === undefined) {
        throw new Error(`missing: ${path}`);
      }
      return content;
    },
    writeAnnounced: async (path: string, content: string) => {
      files.set(path, content);
      written.push(path);
      return 0;
    },
    // Honours `under` (SDK 1.136): the store must ask for its chats folder.
    listMarkdownFiles: async (under?: string) =>
      [...files.keys()].filter((p) => p.toLowerCase().endsWith('.md') && (under === undefined || p.startsWith(`${under}/`))),
    now: () => clock.now,
  };
  return { files, written, clock, ports };
}

const userTurn: ChatNoteTurn = {
  role: 'user',
  at: '2026-09-13T14:32:10',
  meta: {},
  text: 'What is this?',
  attachments: [{ kind: 'note', path: 'daily/a.md' }],
  tool: [],
  context: [],
  contextStatus: null,
  start: 0,
};

const answer = (text: string, meta: ChatNoteTurn['meta'] = {}): ChatNoteTurn => ({
  role: 'assistant',
  at: '2026-09-13T14:32:20',
  meta,
  text,
  attachments: [],
  tool: [],
  context: [],
  contextStatus: null,
  start: 0,
});

describe('VaultChatNoteStore — the store port (contract)', () => {
  // The port's promises, held by the base's chat-note store; a later store (Pia's sessions, req-882) runs the same.
  const stores: Array<[string, () => ConversationStore<ChatNoteTurn, { text: string; provider: string }>]> = [
    ['chat notes', () => new VaultChatNoteStore(fakeVault().ports)],
  ];

  for (const [name, make] of stores) {
    it(`${name}: create keeps the conversation at once, and list names it after its first line`, async () => {
      const store = make();
      const id = await store.create({ text: 'First line\nsecond line', provider: 'p' });
      const listed = await store.list();
      expect(listed.map((meta) => meta.id)).toEqual([id]);
      expect(listed[0]?.title).toBe('First line');
    });

    it(`${name}: append adds turns in order and read returns them with the meta lists show`, async () => {
      const store = make();
      const id = await store.create({ text: 'Question', provider: 'p' });
      await store.append(id, userTurn);
      await store.append(id, answer('Answer.'));
      const read = await store.read(id);
      expect(read.turns.map((turn) => [turn.role, turn.text])).toEqual([['user', 'What is this?'], ['assistant', 'Answer.']]);
      expect(read.meta.id).toBe(id);
      expect(read.meta.title).toBe('Question');
    });

    it(`${name}: read rejects an id the store does not hold`, async () => {
      await expect(make().read('chats/2026/09/none.md')).rejects.toThrow();
    });
  }

  it('lists the most recently active first, and names itself', async () => {
    const vault = fakeVault();
    const store = new VaultChatNoteStore(vault.ports);
    const older = await store.create({ text: 'Older', provider: 'p' });
    vault.clock.now = new Date(2026, 8, 13, 15, 0, 0);
    const newer = await store.create({ text: 'Newer', provider: 'p' });
    expect((await store.list()).map((meta) => meta.id)).toEqual([newer, older]);
    expect(store.id).toBe(CHAT_NOTE_STORE_ID);
  });
});

describe('VaultChatNoteStore: a new chat taken back', () => {
  const withRemoval = () => {
    const vault = fakeVault();
    const store = new VaultChatNoteStore({ ...vault.ports, remove: async (path) => void vault.files.delete(path) });
    return { vault, store, fresh: () => store.create({ text: 'Question', provider: 'p' }) };
  };

  it('goes while nobody but the store wrote into it: its question, a cut, the Private record', async () => {
    const { vault, store, fresh } = withRemoval();
    const id = await fresh();
    await store.append(id, userTurn);
    await store.markPrivate(id);
    expect(await store.discardNew(id)).toBe(true);
    expect(vault.files.size).toBe(0);
    // Its name is free again, and a second call finds nothing of its own.
    expect(await store.discardNew(id).catch(() => 'gone')).toBe(false);
  });

  it('stays once it was changed elsewhere, also when the store writes over that change afterwards', async () => {
    const { vault, store, fresh } = withRemoval();
    const id = await fresh();
    vault.files.set(id, `${vault.files.get(id)!}\nMy own line.\n`);
    expect(await store.discardNew(id)).toBe(false);
    await store.append(id, userTurn);
    expect(await store.discardNew(id)).toBe(false);
    expect(vault.files.get(id)).toContain('My own line.');
  });

  it('stays with an answer in it, when it was there before, and where the host removes nothing', async () => {
    const { vault, store, fresh } = withRemoval();
    const id = await fresh();
    await store.append(id, answer('Answer.'));
    expect(await store.discardNew(id)).toBe(false);
    const other = await fresh();
    expect(await new VaultChatNoteStore({ ...vault.ports, remove: async (path) => void vault.files.delete(path) }).discardNew(other)).toBe(false);
    const bare = new VaultChatNoteStore(fakeVault().ports);
    expect(await bare.discardNew(await bare.create({ text: 'Question', provider: 'p' }))).toBe(false);
  });
});

describe('VaultChatNoteStore: the Private record (D-293)', () => {
  it('is written once and outlives a cut of the turns; a note without frontmatter cannot carry it', async () => {
    const vault = fakeVault();
    const store = new VaultChatNoteStore(vault.ports);
    const id = await store.create({ text: 'Question', provider: 'p' });
    await store.append(id, userTurn);
    expect((await store.read(id)).frontmatter.readPrivate).toBeUndefined();
    expect(await store.markPrivate(id)).toBe(true);
    const writes = vault.written.length;
    expect([await store.markPrivate(id), vault.written.length]).toEqual([true, writes]);
    await store.truncateFrom(id, 0);
    const read = await store.read(id);
    expect([read.frontmatter.readPrivate, read.turns]).toEqual([true, []]);
  });
});

describe('VaultChatNoteStore — create', () => {
  it('builds the nested path from the slugified question and writes a kind:chat fence', async () => {
    const vault = fakeVault();
    const store = new VaultChatNoteStore(vault.ports);
    // German: the title and the file name come in the language of the question.
    const path = await store.create({ text: 'Was ist die Nuss-Aufteilung?', provider: 'zai-glm', model: 'glm-4.7' });
    expect(path).toBe('chats/2026/09/2026-09-13-was-ist-die-nuss-aufteilung.md');
    expect(vault.written).toEqual([path]);

    const view = parseChatNote(vault.files.get(path)!);
    expect(view.frontmatter.kind).toBe('chat');
    expect(view.frontmatter.provider).toBe('zai-glm');
    expect(view.frontmatter.model).toBe('glm-4.7');
    expect(view.frontmatter.title).toBe('Was ist die Nuss-Aufteilung?');
    expect(view.frontmatter.created).toBe('2026-09-13T14:32:00');
    expect(view.frontmatter.updated).toBe('2026-09-13T14:32:00');
    expect(view.turns).toHaveLength(0);
    // Dates are quoted strings (schema rule); kind stays plain.
    expect(vault.files.get(path)).toContain('kind: chat\n');
    expect(vault.files.get(path)).toContain('created: "2026-09-13T14:32:00"');
  });

  it('uniques against existing siblings with -2/-3 suffixes', async () => {
    const vault = fakeVault({ 'chats/2026/09/2026-09-13-topic.md': '---\nkind: chat\n---\n' });
    const store = new VaultChatNoteStore(vault.ports);
    expect(await store.create({ text: 'Topic', provider: 'zai-glm', model: null })).toBe('chats/2026/09/2026-09-13-topic-2.md');
  });

  it('writes a quoted note: binding when a doc key is given, omits it when null', async () => {
    const vault = fakeVault();
    const store = new VaultChatNoteStore(vault.ports);

    const bound = vault.files.get(await store.create({ text: 'Bound', provider: 'zai-glm', model: null, document: 'v1::daily/a.md' }))!;
    expect(bound).toContain('note: "v1::daily/a.md"');
    expect(parseChatNote(bound).frontmatter.note).toBe('v1::daily/a.md');

    const unbound = vault.files.get(await store.create({ text: 'Unbound 2', provider: 'zai-glm', model: null, document: null }))!;
    expect(unbound).not.toContain('note:');
    expect(parseChatNote(unbound).frontmatter.note).toBeNull();
  });

  it('writes and lists the thing a chat belongs to', async () => {
    const vault = fakeVault();
    const store = new VaultChatNoteStore(vault.ports);
    const path = await store.create({ text: 'Bound', provider: 'zai-glm', model: null, about: 'demo::T: 1' });
    expect(vault.files.get(path)).toContain('about: "demo::T: 1"');
    await store.create({ text: 'Other', provider: 'zai-glm', model: null });
    expect((await store.list()).map(({ title, about }) => [title, about])).toEqual(expect.arrayContaining([['Bound', 'demo::T: 1'], ['Other', undefined]]));
  });

  it('list surfaces the note binding as the document, newest first', async () => {
    const vault = fakeVault({
      'chats/2026/09/2026-09-13-old.md': '---\nkind: chat\ntitle: Old\nnote: "v1::a.md"\nupdated: "2026-09-13T10:00:00"\n---\n',
      'chats/2026/09/2026-09-13-new.md': '---\nkind: chat\ntitle: New\nupdated: "2026-09-13T11:00:00"\n---\n',
    });
    const chats = await new VaultChatNoteStore(vault.ports).list();

    expect(chats.map((chat) => chat.title)).toEqual(['New', 'Old']);
    expect(chats[0]?.document).toBeUndefined();
    expect(chats[1]?.document).toBe('v1::a.md');
  });
});

describe('VaultChatNoteStore — append / truncate / outcomes', () => {
  async function storeWithNote() {
    const vault = fakeVault();
    const store = new VaultChatNoteStore(vault.ports);
    const path = await store.create({ text: 'Nuts question', provider: 'zai-glm', model: 'glm-4.7' });
    return { vault, store, path };
  }

  it('append writes the turn and bumps updated while keeping user keys', async () => {
    const { vault, store, path } = await storeWithNote();
    // A key the user added by hand:
    vault.files.set(path, vault.files.get(path)!.replace('---\n', '---\nmy-note: keep me\n'));
    vault.clock.now = new Date(2026, 8, 13, 15, 0, 0);
    await store.append(path, userTurn, { model: 'glm-5' });
    const view = parseChatNote(vault.files.get(path)!);
    expect(view.turns).toHaveLength(1);
    expect(view.turns[0].text).toBe('What is this?');
    expect(view.frontmatter.updated).toBe('2026-09-13T15:00:00');
    expect(view.frontmatter.model).toBe('glm-5');
    expect(vault.files.get(path)).toContain('my-note: keep me');
  });

  it('refuses to write a turn, outcome or title into a note without "kind: chat" and leaves it untouched (D-154)', async () => {
    const concept = '# Nutty-Express\n\n## Kernidee\n\nText.\n';
    const vault = fakeVault({ 'chats/2026/12/nuts.md': concept });
    const store = new VaultChatNoteStore(vault.ports);
    await expect(store.append('chats/2026/12/nuts.md', userTurn)).rejects.toThrow(NotAChatNoteError);
    await expect(store.appendEditOutcome('chats/2026/12/nuts.md', { path: 'x.md', applied: true })).rejects.toThrow(NotAChatNoteError);
    await expect(store.setTitle('chats/2026/12/nuts.md', 'Renamed')).rejects.toThrow(NotAChatNoteError);
    expect(vault.files.get('chats/2026/12/nuts.md')).toBe(concept);
    expect(vault.written).toEqual([]);
  });

  it('review of req-944: holds every id to the chats folder before it reads or writes — for every caller', async () => {
    const note = '---\nkind: chat\ntitle: "x"\n---\n';
    const vault = fakeVault({ 'notes/secret.md': note, 'chats/../notes/secret.md': note, 'chats/a.md.': note });
    const store = new VaultChatNoteStore(vault.ports);
    for (const id of ['notes/secret.md', 'chats/../notes/secret.md', 'C:/chats/a.md', 'chats/a.md.', 'chats/a.md:x', 'chats', 'chats/a.txt']) {
      await expect(store.read(id)).rejects.toThrow(NotInChatsFolderError);
      await expect(store.append(id, userTurn)).rejects.toThrow(NotInChatsFolderError);
      await expect(store.truncateFrom(id, 0)).rejects.toThrow(NotInChatsFolderError);
      await expect(store.setTitle(id, 'Renamed')).rejects.toThrow(NotInChatsFolderError);
      expect(await store.holds(id)).toBe(false);
    }
    expect(await store.holds('chats/a.md')).toBe(true);
    // Milestone 857's later change: a window knows it by its words once its class is lost on the IPC, and says it in the catalog's.
    const lost = await store.read('notes/secret.md').catch((error: unknown) => new Error((error as Error).message));
    expect(isNotInChatsFolder(lost)).toBe(true);
    expect(isNotInChatsFolder(new Error('disk full'))).toBe(false);
    expect(vault.written).toEqual([]);
  });

  it('setTitle rewrites the quoted title, bumps updated, keeps turns and user keys (57e)', async () => {
    const { vault, store, path } = await storeWithNote();
    vault.files.set(path, vault.files.get(path)!.replace('---\n', '---\nmy-note: keep me\n'));
    await store.append(path, userTurn);
    await store.append(path, answer('Answer.'));

    vault.clock.now = new Date(2026, 8, 13, 16, 0, 0);
    await store.setTitle(path, 'Nuss-Aufteilung im Vergleich');

    const view = parseChatNote(vault.files.get(path)!);
    expect(view.frontmatter.title).toBe('Nuss-Aufteilung im Vergleich');
    expect(view.frontmatter.updated).toBe('2026-09-13T16:00:00');
    expect(view.turns).toHaveLength(2);
    expect(vault.files.get(path)).toContain('my-note: keep me');
    expect(vault.files.get(path)).toContain('title: "Nuss-Aufteilung im Vergleich"');
    // The write is announced, so the change round refreshes the picker.
    expect(vault.written).toContain(path);
  });

  it('setTitle with ifTitle writes only while the title still reads it, and says whether it wrote (req-874)', async () => {
    const { vault, store, path } = await storeWithNote();
    const placeholder = parseChatNote(vault.files.get(path)!).frontmatter.title!;

    expect(await store.setTitle(path, 'Generated', { ifTitle: placeholder })).toBe(true);
    expect(parseChatNote(vault.files.get(path)!).frontmatter.title).toBe('Generated');

    await store.setTitle(path, 'Set by hand');
    const written = vault.written.length;
    expect(await store.setTitle(path, 'Generated again', { ifTitle: placeholder })).toBe(false);
    expect(parseChatNote(vault.files.get(path)!).frontmatter.title).toBe('Set by hand');
    expect(vault.written).toHaveLength(written);
  });

  it('serialises concurrent writes — a late title write cannot revert a turn (57e)', async () => {
    const { vault, store, path } = await storeWithNote();
    await store.append(path, userTurn);

    // Both in flight at once: whichever queues first, the other re-reads the post-write raw — the final file
    // carries BOTH effects.
    await Promise.all([store.append(path, answer('Answer.')), store.setTitle(path, 'Neuer Titel')]);

    const view = parseChatNote(vault.files.get(path)!);
    expect(view.frontmatter.title).toBe('Neuer Titel');
    expect(view.turns).toHaveLength(2);
    expect(view.turns[1]?.text).toBe('Answer.');
  });

  it('appendEditOutcome lands in the last assistant turn and bumps updated', async () => {
    const { vault, store, path } = await storeWithNote();
    await store.append(path, userTurn);
    await store.append(path, answer('[Proposed a change to `daily/a.md`]', { durationMs: 900 }), { session: 'sess-1' });
    vault.clock.now = new Date(2026, 8, 13, 16, 0, 0);
    await store.appendEditOutcome(path, { path: 'daily/a.md', applied: true, after: '# applied doc' });
    const view = parseChatNote(vault.files.get(path)!);
    expect(view.turns[1].tool).toEqual([{ kind: 'edit', path: 'daily/a.md', applied: true, after: '# applied doc' }]);
    expect(view.frontmatter.updated).toBe('2026-09-13T16:00:00');
  });

  it('truncateFrom drops the turns and clears the session', async () => {
    const { vault, store, path } = await storeWithNote();
    await store.append(path, userTurn);
    await store.append(path, answer('Because.'), { session: 'sess-1' });
    await store.append(path, { ...userTurn, at: '2026-09-13T17:00:00', text: 'second' });
    vault.clock.now = new Date(2026, 8, 13, 17, 1, 0);
    await store.truncateFrom(path, 2);
    const view = parseChatNote(vault.files.get(path)!);
    expect(view.turns).toHaveLength(2);
    expect(view.frontmatter.session).toBeNull();
    expect(view.frontmatter.updated).toBe('2026-09-13T17:01:00');
  });

  it('read returns the parsed note with its frontmatter beside the meta', async () => {
    const { store, path } = await storeWithNote();
    await store.append(path, answer('Hi.'), { session: 'sess-9' });
    const read = await store.read(path);
    expect(read.frontmatter.session).toBe('sess-9');
    expect(read.frontmatter.provider).toBe('zai-glm');
    expect(read.meta).toEqual({ id: path, title: 'Nuts question', updated: '2026-09-13T14:32:00' });
  });
});

describe('VaultChatNoteStore — list', () => {
  it('returns title+updated metas sorted most-recent-first', async () => {
    const vault = fakeVault({
      'chats/2026/09/2026-09-11-a.md': "---\nkind: chat\ntitle: 'Older'\nupdated: '2026-09-11T10:00:00'\n---\n",
      'chats/2026/09/2026-09-13-b.md': "---\nkind: chat\ntitle: 'Newer'\nupdated: '2026-09-13T09:00:00'\n---\n",
      'notes/plain.md': '# not a chat\n',
    });
    const chats = await new VaultChatNoteStore(vault.ports).list();
    expect(chats.map((c) => c.title)).toEqual(['Newer', 'Older']);
    expect(chats[0].id).toBe('chats/2026/09/2026-09-13-b.md');
  });

  it('creates and lists in the vault chats folder; old chats/ notes no longer count (req-599)', async () => {
    const vault = fakeVault({
      'chats/2026/09/2026-09-11-old.md': "---\nkind: chat\ntitle: 'Old'\nupdated: '2026-09-11T10:00:00'\n---\n",
      '6 - Ressources/AI Chats/2026/09/2026-09-12-kept.md': "---\nkind: chat\ntitle: 'Kept'\nupdated: '2026-09-12T10:00:00'\n---\n",
    });
    const store = new VaultChatNoteStore({ ...vault.ports, chatsDir: async () => '6 - Ressources/AI Chats' });
    const path = await store.create({ text: 'Neue Frage', provider: 'zai-glm', model: null });
    expect(path).toBe('6 - Ressources/AI Chats/2026/09/2026-09-13-neue-frage.md');
    expect((await store.list()).map((c) => c.title)).toEqual(['Neue Frage', 'Kept']);
  });

  it('drops a fenceless file: without a readable "kind: chat" it is no chat (D-154)', async () => {
    const vault = fakeVault({
      'chats/2026/09/broken.md': 'frage"---\nkind: chat\ntitle: "x"\n---\n\n## User\n\nalt\n',
      'chats/2026/09/good.md': "---\nkind: chat\ntitle: 'Good'\nupdated: '2026-09-13T09:00:00'\n---\n",
    });
    expect((await new VaultChatNoteStore(vault.ports).list()).map((c) => c.title)).toEqual(['Good']);
  });

  it('never lists an owner note kept in the chats folder (D-154)', async () => {
    const vault = fakeVault({
      'chats/2026/12/nuts.md': '# Nutty-Express\n\n## Kernidee\n\nText.\n',
      'chats/2026/12/other-kind.md': '---\nkind: concept\n---\n# Concept\n',
      'chats/2026/12/good.md': "---\nkind: chat\ntitle: 'Good'\nupdated: '2026-12-02T09:00:00'\n---\n",
    });
    expect((await new VaultChatNoteStore(vault.ports).list()).map((c) => c.id)).toEqual(['chats/2026/12/good.md']);
  });

  it('logs chat files it must skip (vanished between listing and read)', async () => {
    const vault = fakeVault({
      'chats/2026/09/good.md': "---\nkind: chat\ntitle: 'Good'\nupdated: '2026-09-13T09:00:00'\n---\n",
    });
    const logs: Array<{ message: string; level?: string }> = [];
    const store = new VaultChatNoteStore({
      ...vault.ports,
      listMarkdownFiles: async () => [...(await vault.ports.listMarkdownFiles()), 'chats/2026/09/gone.md'],
      log: (message, level) => {
        logs.push({ message, level });
      },
    });
    expect((await store.list()).map((c) => c.title)).toEqual(['Good']);
    expect(logs).toHaveLength(1);
    expect(logs[0].level).toBe('warn');
    expect(logs[0].message).toContain('chats/2026/09/gone.md');
  });
});

describe('VaultChatNoteStore — a CRLF chat note (req-50)', () => {
  const crlf = (text: string): string => text.replace(/\n/g, '\r\n');

  it('patches the frontmatter of a CRLF note and keeps it CRLF; an LF note stays LF', async () => {
    const vault = fakeVault();
    const store = new VaultChatNoteStore(vault.ports);
    const path = await store.create({ text: 'Line endings', provider: 'zai-glm', model: 'glm-4.7' });
    const content = vault.files.get(path)!;
    const lfPath = path.replace('.md', '-lf.md');
    vault.files.set(lfPath, content);
    vault.files.set(path, crlf(content));
    vault.clock.now = new Date(2026, 8, 13, 15, 0, 0);
    await store.setTitle(path, 'Renamed');
    await store.setTitle(lfPath, 'Renamed');
    const written = vault.files.get(path)!;
    expect(written).not.toMatch(/(^|[^\r])\n/);
    expect(written).toBe(crlf(vault.files.get(lfPath)!));
    expect(parseChatNote(written).frontmatter.title).toBe('Renamed');
    expect(vault.files.get(lfPath)).not.toContain('\r');
  });
});
