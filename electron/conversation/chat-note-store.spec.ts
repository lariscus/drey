import { describe, expect, it, vi } from 'vitest';
import { TurnProject } from './turn-project';
import { CHAT_NOTE_WRITE_ORIGIN, createChatNoteStore, type ChatNoteStoreDeps } from './chat-note-store';

/** A vault manager over one map, the active vault `v1` with its chats folder `AI Chats`. */
function harness(inFront?: { id: string }) {
  const files = new Map<string, string>();
  const writes: Array<{ path: string; vaultId: string | undefined; origin: string | undefined }> = [];
  const announced: unknown[] = [];
  const vaultManager = {
    chatsDirOf: (id?: string) => ((id ?? 'v1') === 'v1' ? 'AI Chats' : 'elsewhere'),
    resolveVaultId: (id?: string) => id ?? 'v1',
    readFile: async (path: string) => {
      const content = files.get(path);
      if (content === undefined) {
        throw new Error(`missing ${path}`);
      }
      return { content };
    },
    writeFile: async (path: string, content: string, vaultId?: string, opts?: { origin?: string }) => {
      files.set(path, content);
      writes.push({ path, vaultId, origin: opts?.origin });
      return 1;
    },
    writeGuarded: async (path: string, content: string, vaultId?: string) => {
      files.set(path, content);
      writes.push({ path, vaultId, origin: undefined });
      return { kind: 'written' };
    },
    deleteEntry: async (path: string) => ({ trashed: files.delete(path) }),
    listMarkdownFiles: async (_vaultId?: string, under?: string) =>
      [...files.keys()].filter((p) => under === undefined || p.startsWith(`${under}/`)),
  } as unknown as ChatNoteStoreDeps['vaultManager'];
  const log = vi.fn();
  const home = inFront === undefined ? undefined : new TurnProject({ activeVaultId: () => inFront.id, listVaults: () => [], listAllVaults: () => [], listWorkspaces: () => [] });
  const store = createChatNoteStore({
    vaultManager,
    ...(home === undefined ? {} : { project: home }),
    vaultAnnouncer: () => ({ announceExternal: (changes) => void announced.push(changes) }),
    log,
  });
  return { files, writes, announced, log, store, home };
}

describe('the base chat-note store (req-877)', () => {
  it('writes a new chat into the active vault\'s chats folder, with the assistant origin, and announces it', async () => {
    const h = harness();
    const id = await h.store.create({ text: 'Where are the chats?', provider: 'p', model: null });
    expect(id.startsWith('AI Chats/')).toBe(true);
    expect(h.writes).toEqual([{ path: id, vaultId: 'v1', origin: CHAT_NOTE_WRITE_ORIGIN }]);
    expect(h.announced).toEqual([{ vaultId: 'v1', changedPaths: [id], deletedPaths: [] }]);
    expect((await h.store.list()).map((meta) => meta.id)).toEqual([id]);
  });

  it('leaves a turn in the project it began in when another is opened meanwhile', async () => {
    const front = { id: 'v1' };
    const h = harness(front);
    await h.home!.within(async () => {
      const id = await h.store.create({ text: 'Long question', provider: 'p', model: null });
      front.id = 'v0';
      await h.store.append(id, { role: 'user', at: '2026-12-24T10:00:00', meta: {}, text: 'Answer', attachments: [], tool: [], context: [], contextStatus: null, start: 0 } as never);
      expect(h.files.get(id)).toContain('Answer');
      expect(await h.store.truncateFrom(id, 0, ['Answer'])).toBe('cut');
      expect(await h.store.discardNew(id)).toBe(true);
    });
    expect(new Set(h.writes.map((write) => write.vaultId))).toEqual(new Set(['v1']));
    expect(h.announced.every((change) => (change as { vaultId: string }).vaultId === 'v1')).toBe(true);
    expect(h.announced.length).toBeGreaterThan(1);
    await h.store.create({ text: 'Next', provider: 'p', model: null });
    expect(h.writes.at(-1)?.vaultId).toBe('v0');
  });

  it('takes a new chat without an answer back through the vault manager, and announces it', async () => {
    const h = harness();
    const id = await h.store.create({ text: 'Fails', provider: 'p', model: null });
    expect(await h.store.discardNew(id)).toBe(true);
    expect(h.files.size).toBe(0);
    expect(h.announced.at(-1)).toEqual({ vaultId: 'v1', changedPaths: [], deletedPaths: [id] });
  });

  it('logs a skipped chat file with its own prefix', async () => {
    const h = harness();
    h.files.set('AI Chats/2026/12/gone.md', '---\nkind: chat\n---\n');
    const original = h.files.get.bind(h.files);
    vi.spyOn(h.files, 'get').mockImplementation((key) => (key === 'AI Chats/2026/12/gone.md' ? undefined : original(key)));
    expect(await h.store.list()).toEqual([]);
    expect(h.log).toHaveBeenCalledWith(expect.stringMatching(/^conversation: chat:list skips AI Chats\/2026\/12\/gone\.md/), 'warn');
  });

  it('is the one store the port names', () => {
    expect(harness().store.id).toBe('chat-notes');
  });
});
