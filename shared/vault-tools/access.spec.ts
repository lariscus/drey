import { describe, expect, it } from 'vitest';
import type { VaultFileEntry, VaultStatus } from '../ipc-api';
import type { SectionSearchProvider } from '../plugin-api';
import { UNLISTED_READS_AS, accessReach, decideAccess, fromPrivate, gateFolder, hasPrivateRule, piaForReader, readsPrivate, routeReadsPrivate, vaultAccessOf, type VaultAccess } from './access';
import { neverReadBy } from './never-read';
import type { ToolVault, VaultCallOptions, VaultToolDeps } from './types';
import { VaultTools } from './vault-tools';

/**
 * The one read point (ADR-0141): one decision over the right the owner set per folder (*Allow*,
 * *Private*, *Deny*), enforced in `ToolScope` for every tool. The fixture is a workspace whose main folder `notes`
 * allows `open/`, denies `open/secret/` and `closed/`, and holds the rest under a stored `ask` (the former *On
 * request*, which reads as {@link UNLISTED_READS_AS}); `plain` is a vault outside every workspace (no right, no gate).
 */
const FILES: Record<string, Record<string, string>> = {
  notes: {
    'open/a.md': '# A\nalpha topic\n',
    'open/secret/s.md': 'secret topic\n',
    'open/link.md': 'a link\n',
    'closed/c.md': 'closed topic\n',
    'journal/j.md': 'journal topic\n',
    'top.md': 'top topic\n',
  },
  plain: { 'p.md': 'plain topic\n' },
};

/** `open/link.md` is a link whose target lies in `closed/`; `open/out.md` one that leaves the vault. */
const LINKS: Record<string, string | null> = { 'open/link.md': 'closed/c.md', 'open/out.md': null };

const RIGHT: VaultAccess = {
  vaults: {
    notes: {
      source: 'main',
      pia: { default: 'ask', folders: { 'main/open': 'open', 'main/open/secret': 'none', 'main/closed': 'none' } },
    },
  },
};

function harness(): { tools: VaultTools; store: Record<string, Record<string, string>>; sidecars: string[] } {
  const store = structuredClone(FILES);
  const sidecars: string[] = [];
  const vault: ToolVault = {
    listVaults: () => Object.keys(store).map((id) => ({ id, name: id === 'notes' ? 'Notes' : 'Plain', path: `/v/${id}`, exists: true, active: id === 'notes' }) as VaultStatus),
    getActiveVaultId: () => 'notes',
    listFiles: async (id) => Object.keys(store[id ?? 'notes'] ?? {}).map((p): VaultFileEntry => ({ name: p, relativePath: p, type: 'file' })),
    listMarkdownFiles: async (id) => Object.keys(store[id ?? 'notes'] ?? {}),
    readFile: async (p, id) => {
      const content = store[id ?? 'notes']?.[p];
      if (content === undefined) {
        throw new Error('missing');
      }
      return { content, modifiedMs: 1 };
    },
    writeFile: async (p, content, id) => {
      store[id ?? 'notes']![p] = content;
      return 2;
    },
    deleteEntry: async () => ({ trashed: false }),
    readReviewSidecar: async (p) => {
      sidecars.push(p);
      return null;
    },
    changeReviewSidecar: async () => undefined,
    realPath: async (p) => (Object.prototype.hasOwnProperty.call(LINKS, p) ? LINKS[p]! : p),
    entryExists: async () => false,
  };
  const search: SectionSearchProvider = {
    search: async (_query: unknown, scope?: { kind: string; vaultId?: string }) =>
      Object.keys(store[scope?.kind === 'vault' && scope.vaultId !== undefined ? scope.vaultId : 'notes'] ?? {}).map((path) => ({ path, line: 1, heading: 'H', text: 'topic', snippet: `topic of ${path}` })),
  } as unknown as SectionSearchProvider;
  const deps: VaultToolDeps = {
    vault,
    getSearchProvider: () => search,
    getTaskProvider: () => null,
    getConfig: () => ({ mcp: { yolo: false } }) as never,
    confirmWrite: async () => true,
    approve: async () => true,
    rename: async (request) => ({ path: request.toRel, written: [], buffers: [], assets: [], failed: [] }),
    announce: () => undefined,
    announceRefresh: () => undefined,
  };
  return { tools: new VaultTools(deps), store, sidecars };
}

// The chip off: only the vault the right names is in reach, so results carry no vault label.
const PIA: VaultCallOptions = { write: 'auto', access: RIGHT, scope: [] };
const textOf = (result: { content: { text: string }[] }): string => result.content.map((c) => c.text).join('\n');

describe('the decision (req-817)', () => {
  it('takes the deepest folder, then the source, then the default — without regard to case', () => {
    expect(decideAccess(RIGHT, 'notes', 'open/a.md')).toBe('open');
    expect(decideAccess(RIGHT, 'notes', 'Open/Secret/s.md')).toBe('none');
    expect(decideAccess(RIGHT, 'notes', 'CLOSED/c.md')).toBe('none');
    expect(decideAccess(RIGHT, 'notes', 'journal/j.md')).toBe(UNLISTED_READS_AS);
    expect(decideAccess(RIGHT, 'notes', 'open./a.md')).toBe('open');
  });

  it('resolves `..`, so a closed folder is not reached by climbing out of a released one', () => {
    expect(decideAccess(RIGHT, 'notes', 'open/../closed/c.md')).toBe('none');
    expect(decideAccess(RIGHT, 'notes', '../outside.md')).toBe('none');
  });

  it('knows no right for a vault outside every workspace: not gated (decision 7)', () => {
    expect(decideAccess(RIGHT, 'plain', 'p.md')).toBeNull();
    expect(decideAccess(undefined, 'notes', 'closed/c.md')).toBeNull();
  });

  it('reads a stored `ask` rule and a folder on no list as UNLISTED_READS_AS, for every reader — no state asks any more', () => {
    expect(decideAccess(RIGHT, 'notes', 'journal/j.md')).toBe(UNLISTED_READS_AS);
    expect(decideAccess(RIGHT, 'notes', 'top.md')).toBe(UNLISTED_READS_AS);
    expect(decideAccess(RIGHT, 'notes', 'closed/c.md')).toBe('none');
    const workspaces = [{ active: true, sources: [{ name: 'W', kind: 'main', vaultId: 'v' }] }];
    expect(decideAccess(vaultAccessOf(workspaces, true), 'v', 'x.md')).toBe(UNLISTED_READS_AS);
    expect(decideAccess(vaultAccessOf(workspaces, false), 'v', 'x.md')).toBe(UNLISTED_READS_AS);
  });

  it('names the outermost folder of an unbroken decision, at least the top folder', () => {
    expect(gateFolder(RIGHT, 'notes', 'open/secret/deep/x.md')).toBe('open/secret');
    expect(gateFolder(RIGHT, 'notes', 'closed/2024/x.md')).toBe('closed');
    expect(gateFolder(RIGHT, 'notes', 'top.md')).toBe('');
  });

  it('Allow and Deny read the same for every reader; only Private depends on the flag', () => {
    const wide = { default: 'open' as const, sources: { main: 'open' as const, drey: 'none' as const }, folders: { 'main/p': 'local' as const } };
    expect(piaForReader(wide, false)).toEqual(wide);
    expect(piaForReader(wide, true)).toEqual({ ...wide, folders: { 'main/p': 'open' } });
  });

  it('a reader without the flag reads an Allow folder; Deny stays closed', async () => {
    const { tools } = harness();
    const workspaces = [{ active: true, pia: RIGHT.vaults['notes']!.pia, sources: [{ name: 'Notes', kind: 'main', vaultId: 'notes' }] }];
    const hosted: VaultCallOptions = { write: 'auto', access: vaultAccessOf(workspaces, false), scope: [] };
    expect(textOf(await tools.call('vault_read', { path: 'open/a.md' }, hosted))).toContain('alpha topic');
    expect(textOf(await tools.call('vault_read', { path: 'closed/c.md' }, hosted))).not.toContain('closed topic');
  });

  it('req-1007: a connection reads Private only with the owner\'s flag — never by its address; a -cloud id stays off', () => {
    expect(readsPrivate({ mayReadPrivate: true, model: 'glm-5.4' })).toBe(true);
    expect(readsPrivate({ mayReadPrivate: true, model: null })).toBe(true);
    expect(readsPrivate({ mayReadPrivate: false, model: 'qwen3' })).toBe(false);
    expect(readsPrivate({ model: 'qwen3' })).toBe(false);
    expect(readsPrivate({ mayReadPrivate: null, model: 'qwen3' })).toBe(false);
    expect(readsPrivate(undefined)).toBe(false);
    expect(readsPrivate({ mayReadPrivate: true, model: 'gpt-oss:120b-cloud' })).toBe(false);
    expect(readsPrivate({ mayReadPrivate: true, model: 'Some-Model-CLOUD' })).toBe(false);
    expect(readsPrivate({ mayReadPrivate: true, model: 'cloudy-7b' })).toBe(true);
  });

  it('owner 2026-12-22: a harness turn reads Private only on exactly the flagged route; no route known, none flagged, or a -cloud id stays off', () => {
    const flagged = 'kimi/moonshot/kimi';
    expect(routeReadsPrivate({ served: flagged, flagged })).toBe(true);
    expect(routeReadsPrivate({ served: 'org/kimi/moonshot/kimi', flagged: 'org/kimi/moonshot/kimi' })).toBe(true);
    expect(routeReadsPrivate({ served: 'kimi/moonshot-2/kimi', flagged })).toBe(false);
    expect(routeReadsPrivate({ served: null, flagged })).toBe(false);
    expect(routeReadsPrivate({ served: flagged, flagged: null })).toBe(false);
    expect(routeReadsPrivate({ served: null, flagged: null })).toBe(false);
    // The -cloud rule is judged on the model part of the route key itself.
    expect(routeReadsPrivate({ served: 'glm:cloud/a/opencode', flagged: 'glm:cloud/a/opencode' })).toBe(false);
    expect(routeReadsPrivate({ served: 'gpt-oss-cloud/a/opencode', flagged: 'gpt-oss-cloud/a/opencode' })).toBe(false);
    // A key that is not a route reads nothing.
    expect(routeReadsPrivate({ served: 'kimi', flagged: 'kimi' })).toBe(false);
    expect(routeReadsPrivate({ served: 'kimi//kimi', flagged: 'kimi//kimi' })).toBe(false);
  });

  it('builds the access from the workspaces: the active one first (decision 10), none without a workspace (decision 7)', () => {
    const shared = { name: 'shared', kind: 'folder', vaultId: 'v-shared' };
    const access = vaultAccessOf(
      [
        { active: false, pia: { default: 'open' }, sources: [{ name: 'Other', kind: 'main', vaultId: 'v-other' }, shared] },
        { active: true, pia: { default: 'ask', sources: { shared: 'none' } }, sources: [{ name: 'Work', kind: 'main', vaultId: 'v-work' }, shared] },
      ],
      true,
    );
    expect(access?.vaults['v-work']).toEqual({ source: 'main', pia: { default: UNLISTED_READS_AS, sources: { shared: 'none' } } });
    expect(decideAccess(access, 'v-shared', 'x.md')).toBe('none');
    expect(decideAccess(access, 'v-other', 'x.md')).toBe('open');
    expect(vaultAccessOf([], true)).toBeUndefined();
  });

  it('takes conversations for private in every workspace while the lists of one cannot be read', () => {
    const read = { active: true, pia: { default: 'open' as const }, sources: [{ name: 'Home', kind: 'main', vaultId: 'v1' }] };
    const broken = { active: false, pia: { default: 'open' as const }, sources: [{ name: 'Other', kind: 'main', vaultId: 'v2' }] };
    expect(hasPrivateRule(vaultAccessOf([read, broken], false))).toBe(false);
    for (const flag of ['piaUnreadable', 'denyUnreadable'] as const) {
      const access = vaultAccessOf([read, { ...broken, [flag]: true as const }], false);
      expect(hasPrivateRule(access)).toBe(true);
      expect(decideAccess(access, 'v1', 'a.md')).toBe('open');
    }
  });

  it('closes a workspace whose lists cannot be read for every reader — a misspelt rule never falls to an open folder', () => {
    const workspace = { active: true, pia: { default: 'open' as const }, piaUnreadable: true as const, sources: [{ name: 'Home', kind: 'main', vaultId: 'v1' }] };
    expect(decideAccess(vaultAccessOf([workspace], true), 'v1', 'x.md')).toBe('none');
    expect(decideAccess(vaultAccessOf([workspace], false), 'v1', 'x.md')).toBe('none');
  });

  it('lists her reach in two groups, names only', () => {
    expect(accessReach(RIGHT, new Map([['notes', 'Notes']]))).toEqual({
      released: UNLISTED_READS_AS === 'open' ? ['Notes', 'Notes/open/'] : ['Notes/open/'],
      excluded: [...(UNLISTED_READS_AS === 'open' ? [] : ['Notes']), 'Notes/closed/', 'Notes/open/secret/'],
    });
  });
});

describe('the gate in the tools (req-817)', () => {
  it('lists released files only and names the folders it holds back, never a file in them', async () => {
    const text = textOf(await harness().tools.call('vault_list', { vault: 'notes' }, PIA));
    expect(text).toContain('open/a.md');
    expect(text).not.toMatch(/s\.md|c\.md/);
    expect(text).not.toContain('Not allowed yet');
    expect(text).toContain('Denied — do not read, do not ask: closed/, open/secret/');
  });

  it('searches released folders only and says so in its last lines', async () => {
    const text = textOf(await harness().tools.call('vault_search', { query: 'topic', vault: 'notes' }, PIA));
    expect(text).toContain('open/a.md');
    expect(text).not.toMatch(/secret topic|closed topic/);
    expect(text).toContain('[searched allowed folders only]');
    expect(text).toContain('Denied — do not read, do not ask: closed/, open/secret/');
  });

  it('answers a tag search from released folders only', async () => {
    const text = textOf(await harness().tools.call('vault_search', { tags: ['x'], vault: 'notes' }, PIA));
    expect(text).toContain('topic of open/a.md');
    expect(text).not.toMatch(/topic of (closed|open\/secret)/);
    expect(text).toContain('[searched allowed folders only]');
  });

  it('refuses a read in an excluded folder with no content and no next step; a folder on no list reads as UNLISTED_READS_AS', async () => {
    const { tools } = harness();
    const closed = await tools.call('vault_read', { path: 'open/secret/s.md' }, PIA);
    expect(closed.isError).toBe(true);
    expect(textOf(closed)).toBe('Error: "open/secret/" in "Notes" is denied for you. Do not read it and do not ask for it.');
    const unlisted = textOf(await tools.call('vault_read', { path: 'journal/j.md' }, PIA));
    expect(UNLISTED_READS_AS === 'open' ? unlisted.includes('journal topic') : unlisted.startsWith('Error:')).toBe(true);
    expect(textOf(await tools.call('vault_read', { path: 'open/a.md' }, PIA))).toContain('2: alpha topic');
  });

  it('cannot be passed by another case, a trailing dot or `..`', async () => {
    const { tools } = harness();
    expect(textOf(await tools.call('vault_read', { path: 'Closed/c.md' }, PIA))).toMatch(/is denied for you/);
    expect(textOf(await tools.call('vault_read', { path: 'closed./c.md' }, PIA))).toMatch(/is denied for you/);
    expect(textOf(await tools.call('vault_read', { path: 'open/../closed/c.md' }, PIA))).toMatch(/climbs with "\.\."/);
  });

  it('judges a link by its target: a released note cannot lead into an excluded folder, nor out of the vault', async () => {
    const { tools } = harness();
    expect(textOf(await tools.call('vault_read', { path: 'open/link.md' }, PIA))).toMatch(/^Error: "closed\/" in "Notes" is denied for you/);
    expect(textOf(await tools.call('vault_read', { path: 'open/out.md' }, PIA))).toMatch(/links to a place outside its folder/);
  });

  it('gates the comment tools as the read', async () => {
    const { tools, sidecars } = harness();
    expect(textOf(await tools.call('vault_comments', { path: 'closed/c.md' }, PIA))).toMatch(/is denied for you/);
    expect(textOf(await tools.call('vault_comment_add', { path: 'closed/c.md', quote: 'closed', text: 'x' }, PIA))).toMatch(/is denied for you/);
    expect(sidecars).toEqual([]);
  });

  it('changes nothing in a folder she may not read', async () => {
    const { tools, store } = harness();
    const results = [
      await tools.call('vault_edit', { path: 'closed/c.md', edits: [{ old_text: 'closed', new_text: 'x' }] }, PIA),
      await tools.call('vault_write', { path: 'closed/new.md', content: 'x', mode: 'create' }, PIA),
      await tools.call('vault_move', { from: 'open/a.md', to: 'closed/a.md' }, PIA),
      await tools.call('vault_move', { from: 'closed/c.md', to: 'open/c.md' }, PIA),
      await tools.call('vault_delete', { path: 'closed/c.md' }, PIA),
    ];
    for (const result of results) {
      expect(result.isError).toBe(true);
      expect(textOf(result)).toMatch(/is denied for you/);
    }
    expect(store).toEqual(FILES);
  });

  it('puts every vault the right names in reach with the chip off; the chip still bounds a vault without a right (decisions 4, 7)', async () => {
    const { tools } = harness();
    const chipOff: VaultCallOptions = { ...PIA, scope: [] };
    expect(tools.list(chipOff).map((tool) => tool.name)).toContain('vault_read');
    expect(textOf(await tools.call('vault_read', { path: 'open/a.md', vault: 'notes' }, chipOff))).toContain('alpha topic');
    expect(textOf(await tools.call('vault_read', { path: 'p.md', vault: 'plain' }, chipOff))).toMatch(/vault "plain" is not available/);
    expect(textOf(await tools.call('vault_read', { path: 'p.md', vault: 'plain' }, { ...PIA, scope: ['plain'] }))).toContain('plain topic');
  });

  it('leaves a call without a right as it was — a connected program, a plain vault', async () => {
    const { tools } = harness();
    expect(textOf(await tools.call('vault_read', { path: 'closed/c.md' }, { write: 'auto' }))).toContain('closed topic');
    expect(textOf(await tools.call('vault_list', { vault: 'notes' }, { write: 'auto' }))).toContain('closed/c.md');
  });
});

/** Rule 1: a folder on the *Private* list — read only by a reader whose connection carries the owner's flag. */
describe('Private (rule 1)', () => {
  const pia = { default: 'open' as const, folders: { 'main/journal': 'local' as const } };
  const workspaces = [{ active: true, pia, sources: [{ name: 'Notes', kind: 'main', vaultId: 'notes' }] }];
  const options = (mayReadPrivate: boolean): VaultCallOptions => ({ write: 'auto', access: vaultAccessOf(workspaces, mayReadPrivate), scope: [] });

  it('reads as open for a reader with the flag and as private for any other', () => {
    expect(decideAccess(vaultAccessOf(workspaces, true), 'notes', 'journal/j.md')).toBe('open');
    expect(decideAccess(vaultAccessOf(workspaces, false), 'notes', 'journal/j.md')).toBe('local');
  });

  it('a reader with the flag lists, searches and reads it, and the result says it came from Private', async () => {
    const { tools } = harness();
    const read = await tools.call('vault_read', { path: 'journal/j.md' }, options(true));
    expect(textOf(read)).toContain('journal topic');
    expect(read.private).toBe(true);
    const list = await tools.call('vault_list', { vault: 'notes' }, options(true));
    expect(textOf(list)).toContain('journal/j.md');
    expect(list.private).toBe(true);
    expect((await tools.call('vault_search', { query: 'topic', vault: 'notes' }, options(true))).private).toBe(true);
  });

  it('a read outside Private carries no such word, even where a Private folder exists', async () => {
    const { tools } = harness();
    expect((await tools.call('vault_read', { path: 'open/a.md' }, options(true))).private).toBeUndefined();
    expect((await tools.call('vault_list', { vault: 'notes', path: 'open' }, options(true))).private).toBeUndefined();
  });

  it('a link into a Private folder under an open name binds the call where it leads', async () => {
    const { tools } = harness();
    const linked = { default: 'open' as const, folders: { 'main/closed': 'local' as const } };
    const access = vaultAccessOf([{ active: true, pia: linked, sources: [{ name: 'Notes', kind: 'main', vaultId: 'notes' }] }], true);
    const read = await tools.call('vault_read', { path: 'open/link.md' }, { write: 'auto', access, scope: [] });
    expect(read.isError).toBeUndefined();
    expect(read.private).toBe(true);
  });

  it('a reader without the flag is refused on list, search and read, with its own sentence and no content', async () => {
    const { tools } = harness();
    const read = textOf(await tools.call('vault_read', { path: 'journal/j.md' }, options(false)));
    expect(read).toBe('Error: "journal/" in "Notes" is private: only a model trusted with private folders reads it, and you are not one. Do not read it and do not ask for it.');
    const list = textOf(await tools.call('vault_list', { vault: 'notes' }, options(false)));
    expect(list).not.toContain('j.md');
    expect(list).toContain('Denied — do not read, do not ask: journal/');
    expect(textOf(await tools.call('vault_search', { query: 'topic', vault: 'notes' }, options(false)))).not.toContain('journal topic');
  });

  it('stands on the allowed line for a reader with the flag and on the denied line for any other', () => {
    const names = new Map([['notes', 'Notes']]);
    expect(accessReach(vaultAccessOf(workspaces, true), names).released).toContain('Notes/journal/');
    expect(accessReach(vaultAccessOf(workspaces, false), names).excluded).toContain('Notes/journal/');
  });
});

describe('a folder with two names inside a vault', () => {
  const linked = { name: 'linked', kind: 'folder', vaultId: 'v2', path: 'C:/notes/open/lk', real: 'C:/notes/priv' };
  const main = { name: 'Notes', kind: 'main', vaultId: 'v1', path: 'C:/notes' };

  it('is closed by both, a Private one is from Private by both, and so is its Never read list', () => {
    const access = vaultAccessOf([{ active: true, sources: [main, linked], pia: { default: 'open', sources: { linked: 'local' } } }, { active: false, sources: [linked], deny: ['plan.md'] }], false);
    for (const path of ['open/lk/a.md', 'priv/a.md']) {
      expect(decideAccess(access, 'v1', path), path).toBe('local');
      expect(fromPrivate(access, 'v1', path), path).toBe(true);
    }
    expect(['open/lk/plan.md', 'priv/plan.md', 'plan.md'].map((path) => neverReadBy(access, 'v1', path))).toEqual([true, true, false]);
    expect(decideAccess(access, 'v1', 'open/b.md')).toBe('open');
  });
});
