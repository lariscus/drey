import { LINKS_UNREAD } from '../link-rewrite/rewriter';
import { describe, expect, it } from 'vitest';
import type { VaultFileEntry, VaultStatus } from '../ipc-api';
import { moveAsks, vaultAccessOf, writeAsks, type AccessWorkspace } from './access';
import { suggestSession } from './suggest';
import { NO_VAULT, type ToolVault, type VaultCallOptions, type VaultToolDeps } from './types';
import { VaultTools } from './vault-tools';
import { LINKED_LANDING, landingOf } from './write-place';
import { NO_LINKS } from '../no-links.fixture';

/**
 * ADR-0141 rule 3 (owner 2026-12-21, "Nachfragen"): a conversation that read a *Private* folder asks the owner before
 * it changes anything that does not land in a *Private* folder — whatever the write rule. `diary/` is Private;
 * `open/to-diary.md` is a link into it, `diary/to-open.md` a link out of it.
 */
const WORKSPACE: AccessWorkspace = { active: true, pia: { default: 'open', folders: { 'main/diary': 'local' } }, sources: [{ name: 'Notes', kind: 'main', vaultId: 'notes' }] };
const ACCESS = vaultAccessOf([WORKSPACE], true);
const LINKS: Record<string, string> = { 'open/to-diary.md': 'diary/linked.md', 'diary/to-open.md': 'open/linked.md' };

interface Asked {
  readonly writes: string[];
  readonly approvals: string[];
  readonly reasons: string[];
}

function harness(answer: boolean, linked: readonly string[] = [], failed: { path: string; reason: string }[] = []): { tools: VaultTools; store: Record<string, string>; asked: Asked } {
  const store: Record<string, string> = { 'open/a.md': '# A\n\nalpha\n', 'diary/d.md': '# D\n', 'open/to-diary.md': 'x', 'diary/to-open.md': 'y' };
  const asked: Asked = { writes: [], approvals: [], reasons: [] };
  const tab = { text: 'unsaved draft\n' };
  const vault: ToolVault = {
    listVaults: () => [{ id: 'notes', name: 'Notes', path: '/n', exists: true, active: true } as VaultStatus],
    getActiveVaultId: () => 'notes',
    listFiles: async () => Object.keys(store).map((p): VaultFileEntry => ({ name: p, relativePath: p, type: 'file' })),
    listMarkdownFiles: async () => Object.keys(store),
    readFile: async (p) => {
      const content = store[p];
      if (content === undefined) {
        throw Object.assign(new Error('missing'), { code: 'ENOENT' });
      }
      return { content, modifiedMs: 1 };
    },
    writeFile: async (p, content) => {
      store[p] = content;
      return 2;
    },
    deleteEntry: async () => ({ trashed: true }),
    readReviewSidecar: async () => null,
    changeReviewSidecar: async () => undefined,
    realPath: async (p: string) => LINKS[p] ?? p,
    entryExists: async () => false,
    linked: async (p: string) => linked.includes(p),
  };
  const deps: VaultToolDeps = {
    vault,
    getSearchProvider: () => null,
    getTaskProvider: () => null,
    getConfig: () => ({ mcp: { yolo: true } }) as never,
    confirmWrite: async (change) => (asked.writes.push(change.path), asked.reasons.push(change.reason ?? ''), answer),
    approve: async (request) => (asked.approvals.push(request.tool), asked.reasons.push(request.reason ?? ''), answer),
    // One tab outside every vault (never saved), `Untitled.md`.
    openDocs: {
      peek: async (vaultId, path) => (vaultId === NO_VAULT && path === 'Untitled.md' ? { content: tab.text, dirty: true } : null),
      dirty: async () => [],
      apply: async (_vaultId, _path, { after }) => ((tab.text = after), 'unsaved'),
      relink: async () => true,
      moved: async () => undefined,
      closed: async () => undefined,
    },
    rename: async (request) => ({ path: request.toRel, written: [], buffers: [], assets: [], failed }),
    announce: () => undefined,
    announceRefresh: () => undefined,
  };
  return { tools: new VaultTools(deps), store, asked };
}

const BOUND: VaultCallOptions = { write: 'auto', access: ACCESS, scope: [], bound: () => true };
const FREE: VaultCallOptions = { write: 'auto', access: ACCESS, scope: [] };
const create = (path: string) => ({ path, content: 'what the diary said', mode: 'create' });

describe('the rule (writeAsks)', () => {
  it('asks only for a bound conversation, and only where the change does not land in Private', () => {
    expect(writeAsks(ACCESS, 'notes', 'open/a.md', true)).toBe(true);
    expect(writeAsks(ACCESS, 'notes', 'diary/d.md', true)).toBe(false);
    expect(writeAsks(ACCESS, 'notes', 'open/a.md', false)).toBe(false);
    expect(writeAsks(undefined, 'notes', 'open/a.md', true)).toBe(true);
  });
});

describe('the vault set asks a bound conversation before it writes outside Private, whatever the write rule', () => {
  it('a write to an Allow folder under `auto` is asked; declined, nothing is written', async () => {
    const h = harness(false);
    const result = await h.tools.call('vault_write', create('open/new.md'), BOUND);
    expect(h.asked.writes).toEqual(['open/new.md']);
    expect(result.isError).toBe(true);
    expect(h.store['open/new.md']).toBeUndefined();
  });

  it('approved, the write lands — asked once, not twice under `confirm`', async () => {
    const h = harness(true);
    await h.tools.call('vault_edit', { path: 'open/a.md', edits: [{ old_text: 'alpha', new_text: 'beta' }] }, { ...BOUND, write: 'confirm' });
    expect(h.asked.writes).toEqual(['open/a.md']);
    expect(h.store['open/a.md']).toContain('beta');
  });

  it('a write into Private, or of a conversation that is not bound, is not asked under `auto`', async () => {
    const h = harness(false);
    await h.tools.call('vault_write', create('diary/new.md'), BOUND);
    await h.tools.call('vault_write', create('open/free.md'), FREE);
    expect(h.asked.writes).toEqual([]);
    expect(h.store['diary/new.md']).toBeDefined();
    expect(h.store['open/free.md']).toBeDefined();
  });

  it('is judged where the change really lands: a link into Private is not asked, a link out of it is', async () => {
    const h = harness(true);
    await h.tools.call('vault_write', { path: 'open/to-diary.md', content: 'z', mode: 'overwrite' }, BOUND);
    await h.tools.call('vault_write', { path: 'diary/to-open.md', content: 'z', mode: 'overwrite' }, BOUND);
    expect(h.asked.writes).toEqual(['diary/to-open.md']);
  });

  it('a move out of Private is asked; declined, nothing moves', async () => {
    const h = harness(false);
    const out = await h.tools.call('vault_move', { from: 'diary/d.md', to: 'open/d.md' }, BOUND);
    expect(h.asked.approvals).toEqual(['vault_move']);
    expect(out.isError).toBe(true);
  });

  it('a comment on a note outside Private is asked; declined, its sidecar is not written', async () => {
    const h = harness(false);
    const result = await h.tools.call('vault_comment_add', { path: 'open/a.md', quote: 'alpha', text: 'from the diary' }, BOUND);
    expect(h.asked.approvals).toEqual(['vault_comment_add']);
    expect(result.isError).toBe(true);
  });
});

/** Review of b1621025c: the gaps of rule 3's first build. */
describe('rule 3, closed gaps', () => {
  it('says why it asks: every rule-3 ask carries the reason', async () => {
    const h = harness(true);
    await h.tools.call('vault_write', create('open/new.md'), BOUND);
    await h.tools.call('vault_move', { from: 'open/a.md', to: 'open/b.md' }, BOUND);
    expect(h.asked.reasons).toEqual(['private-read', 'private-read']);
  });

  it('asks every move while bound, inside Private too — a move rewrites links elsewhere', async () => {
    const h = harness(true);
    await h.tools.call('vault_move', { from: 'diary/d.md', to: 'diary/old/d.md' }, BOUND);
    await h.tools.call('vault_move', { from: 'open/a.md', to: 'open/b.md' }, FREE);
    expect(h.asked.approvals).toEqual(['vault_move']);
  });

  it('a suggestion on a note linked into Private is asked: its sidecar lands outside, by the note\'s own name', async () => {
    const h = harness(true);
    const options: VaultCallOptions = { ...BOUND, suggest: suggestSession('Pia') };
    await h.tools.call('vault_write', { path: 'open/to-diary.md', content: 'new text', mode: 'overwrite', why: 'from the diary' }, options);
    expect(h.asked.writes).toEqual(['open/to-diary.md']);
  });

  it('a tab outside every vault is asked too, live edit included', async () => {
    const h = harness(false);
    const options: VaultCallOptions = { ...BOUND, files: [{ vaultId: NO_VAULT, path: 'Untitled.md', live: true }] };
    const result = await h.tools.call('vault_edit', { path: 'Untitled.md', edits: [{ old_text: 'draft', new_text: 'diary' }] }, options);
    expect(h.asked.writes).toEqual(['Untitled.md']);
    expect(result.isError).toBe(true);
  });

  it('asks after every refusal: a quote not in the note or a missing thread is refused without asking', async () => {
    const h = harness(true);
    await h.tools.call('vault_comment_add', { path: 'open/a.md', quote: 'not there', text: 'x' }, BOUND);
    await h.tools.call('vault_comment_reply', { path: 'open/a.md', thread: 'nope', text: 'x' }, BOUND);
    expect(h.asked.approvals).toEqual([]);
  });
});

/** The owner's ruling on moves (2026-12-21, "Immer nachfragen"): out of Private is always asked, bound or not. */
describe('a move out of Private', () => {
  const move = (from: string, to: string) => ({ from, to });

  it('the rule: source in Private, target outside it — nothing else', () => {
    expect(moveAsks(ACCESS, 'notes', 'diary/d.md', 'open/d.md')).toBe(true);
    expect(moveAsks(ACCESS, 'notes', 'diary/d.md', 'diary/old/d.md')).toBe(false);
    expect(moveAsks(ACCESS, 'notes', 'open/a.md', 'diary/a.md')).toBe(false);
    expect(moveAsks(undefined, 'notes', 'diary/d.md', 'open/d.md')).toBe(false);
  });

  it('is asked of a conversation that is not bound, under `auto`, with the Private tag; declined, nothing moves', async () => {
    const h = harness(false);
    const out = await h.tools.call('vault_move', move('diary/d.md', 'open/d.md'), FREE);
    expect(h.asked.approvals).toEqual(['vault_move']);
    expect(h.asked.reasons).toEqual(['private-read']);
    expect(out.isError).toBe(true);
  });

  it('within Private or into it, an unbound conversation moves under `auto` without asking', async () => {
    const h = harness(true);
    await h.tools.call('vault_move', move('diary/d.md', 'diary/old/d.md'), FREE);
    await h.tools.call('vault_move', move('open/a.md', 'diary/a.md'), FREE);
    expect(h.asked.approvals).toEqual([]);
  });

  it('is judged where source and target really land: a link into Private moved out is asked, a link out of it is not', async () => {
    const h = harness(true);
    await h.tools.call('vault_move', move('open/to-diary.md', 'open/x.md'), FREE);
    expect(h.asked.approvals).toEqual(['vault_move']);
    await h.tools.call('vault_move', move('diary/to-open.md', 'open/y.md'), FREE);
    expect(h.asked.approvals).toEqual(['vault_move']);
  });

  it('under `confirm` it is asked once', async () => {
    const h = harness(true);
    await h.tools.call('vault_move', move('diary/d.md', 'open/d.md'), { ...FREE, write: 'confirm' });
    expect(h.asked.approvals).toEqual(['vault_move']);
  });

  it('a reader without the flag (a crew run, a program on Drey\'s MCP server) is refused before any ask', async () => {
    const h = harness(true);
    const out = await h.tools.call('vault_move', move('diary/d.md', 'open/d.md'), { write: 'auto', access: vaultAccessOf([WORKSPACE], false), scope: [] });
    expect(out.isError).toBe(true);
    expect(h.asked.approvals).toEqual([]);
  });

  it('a move names a note it could not update only to a reader who may read it', async () => {
    const h = harness(true, [], [{ path: 'open/b.md', reason: 'locked' }, { path: 'diary/secret.md', reason: 'locked' }, { path: 'open/c: d.md', reason: 'locked' }]);
    const hosted = await h.tools.call('vault_move', move('open/a.md', 'open/c.md'), { write: 'auto', access: vaultAccessOf([WORKSPACE], false), scope: [] });
    const text = JSON.stringify(hosted.content);
    expect(text).toContain('open/b.md: locked; open/c: d.md: locked');
    expect(text).toContain('1 other file could not be updated');
    expect(text).not.toContain('secret');
  });

  it('a move does not count what it could not read where the reader may not look', async () => {
    const h = harness(true, [], [{ path: 'open/b.md', reason: LINKS_UNREAD }, { path: 'diary', reason: LINKS_UNREAD }]);
    const hosted = await h.tools.call('vault_move', move('open/a.md', 'open/c.md'), { write: 'auto', access: vaultAccessOf([WORKSPACE], false), scope: [] });
    const text = JSON.stringify(hosted.content);
    expect(text).toContain('open/b.md: it could not be read');
    expect(text).not.toMatch(/diary|other file/);
  });
});

/** A hard link has no "where it points": its other names may lie in an Allow folder, so its landing is unknown. */
describe('rule 3 and a file with a second name on disk (a hard link)', () => {
  it('landingOf rejects for a linked file; an ordinary or a new one lands as before', async () => {
    const vault = { ...NO_LINKS, linked: async (p: string) => p === 'diary/d.md' };
    await expect(landingOf(vault, 'notes', 'diary/d.md')).rejects.toThrow(LINKED_LANDING);
    await expect(landingOf(vault, 'notes', 'diary/new.md')).resolves.toBe('diary/new.md');
  });

  it('a bound write to a linked file in Private is asked, with the reason; an unlinked one is not', async () => {
    const h = harness(false, ['diary/d.md']);
    const result = await h.tools.call('vault_write', { path: 'diary/d.md', content: 'z', mode: 'overwrite' }, BOUND);
    await h.tools.call('vault_write', create('diary/new.md'), BOUND);
    expect(h.asked.writes).toEqual(['diary/d.md']);
    expect(h.asked.reasons).toEqual(['private-read']);
    expect(result.isError).toBe(true);
    expect(h.store['diary/d.md']).toBe('# D\n');
  });

  it('a move of a linked file is asked of an unbound conversation too: its source may be Private', async () => {
    const h = harness(false, ['open/a.md']);
    const out = await h.tools.call('vault_move', { from: 'open/a.md', to: 'open/b.md' }, FREE);
    expect(h.asked.approvals).toEqual(['vault_move']);
    expect(out.isError).toBe(true);
  });
});
