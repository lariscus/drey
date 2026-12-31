import { describe, expect, it } from 'vitest';
import type { SectionSearchProvider, TaskQueryProvider } from '../plugin-api';
import type { VaultStatus } from '../ipc-api';
import { runTagSearch, sectionRecordsFor, type SearchableSection, type TagSearchQuery } from '../section-search';
import type { ToolVault, VaultToolDeps } from './types';
import { VaultTools } from './vault-tools';
import { NO_LINKS } from '../no-links.fixture';

const SECTIONS = [
  { path: 'a.md', heading: 'Upper', line: 1, snippet: 'Red Fox', text: 'Red Fox jumps' },
  { path: 'b.md', heading: 'lower', line: 1, snippet: 'fox red', text: 'a fox, a red one' },
  { path: 'md.md', heading: 'md.md', line: 1, snippet: 'x', text: 'x' },
];

/** A provider that answers every section, as the tags index does for a tag they all carry. */
const provider = { search: async () => SECTIONS } as unknown as SectionSearchProvider;

function tools(
  getSearchProvider: VaultToolDeps['getSearchProvider'],
  getTaskProvider: VaultToolDeps['getTaskProvider'] = () => null,
  notes: Readonly<Record<string, string>> = {},
  vaults: readonly string[] = ['notes'],
): VaultTools {
  const vault: ToolVault = {
    listVaults: () => vaults.map((id, at) => ({ id, name: id === 'notes' ? 'Notes' : id, path: `/${id}`, exists: true, active: at === 0 }) as VaultStatus),
    getActiveVaultId: () => vaults[0]!,
    listFiles: async () => [],
    listMarkdownFiles: async () => Object.keys(notes),
    readFile: async (path) => ({ content: notes[path] ?? '', modifiedMs: 1 }),
    writeFile: async () => 1,
    ...NO_LINKS,
    deleteEntry: async () => ({ trashed: false }),
  };
  return new VaultTools({ vault, getSearchProvider, getTaskProvider, getConfig: () => ({ mcp: { yolo: false } }) } as unknown as VaultToolDeps);
}

const search = async (set: VaultTools, args: Record<string, unknown>): Promise<string> =>
  (await set.call('vault_search', args)).content[0]!.text;

describe('vault_search with tags', () => {
  const found = async (args: Record<string, unknown>): Promise<string[]> => {
    const text = await search(tools(() => provider), { tags: ['t'], ...args });
    return ['a.md', 'b.md', 'md.md'].filter((path) => new RegExp(`^${path.replace('.', '\\.')}:`, 'm').test(text));
  };

  it('honours case_sensitive', async () => {
    expect(await found({ query: 'fox' })).toEqual(['a.md', 'b.md']);
    expect(await found({ query: 'Fox', case_sensitive: true })).toEqual(['a.md']);
  });

  it('keeps a quoted phrase whole', async () => {
    expect(await found({ query: '"red fox"' })).toEqual(['a.md']);
  });

  it('matches a regular expression line by line, the heading included', async () => {
    expect(await found({ query: '^upper$', regex: true })).toEqual(['a.md']);
  });

  it('does not match the file name, as without tags', async () => {
    expect(await found({ query: 'md' })).toEqual([]);
  });

  it('says the plugin is off where its provider is missing', async () => {
    expect(await search(tools(() => null), { tags: ['t'] })).toContain('searching by tag is not available');
  });
});

describe('vault_search and other forms of a word', () => {
  const notes = { 'a.md': '# May\nRechnung offen\n', 'b.md': '# June\nRechnungen offen\n# July\nRechnung da\n' };
  const lines = async (args: Record<string, unknown>): Promise<string[]> =>
    (await search(tools(() => null, undefined, notes), args)).split('\n').filter((line) => /^ {2}\d|^Other/.test(line)).map((line) => line.trim());

  it('shows them after the last note, and only where the limit has room', async () => {
    expect(await lines({ query: 'Rechnungen' })).toEqual(['2: Rechnungen offen', 'Other forms of the words:', '2: Rechnung offen', '4: Rechnung da']);
    expect(await lines({ query: 'Rechnungen', max_results: 1 })).toEqual(['2: Rechnungen offen']);
  });

  it('with tags, shows them after the typed word of every vault', async () => {
    const tagged: Record<string, SearchableSection[]> = {
      v1: sectionRecordsFor('a.md', '# A #t\nRechnung eins\n# B #t\nRechnung zwei\n'),
      v2: sectionRecordsFor('b.md', '# C #t\nRechnungen drei\n'),
    };
    const byVault = { search: async (query: TagSearchQuery, scope: { vaultId: string }) => runTagSearch(tagged[scope.vaultId]!, query) } as unknown as SectionSearchProvider;
    const ask = async (limit: number): Promise<string[]> =>
      (await search(tools(() => byVault, undefined, {}, ['v1', 'v2']), { query: 'Rechnungen', tags: ['t'], vault: 'all', max_results: limit }))
        .split('\n')
        .filter((line) => /^\s+Rechnung|^Other|^3 sections/.test(line))
        .map((line) => line.trim());
    expect(await ask(2)).toEqual(['3 sections match "Rechnungen" #t (first 2 shown):', 'Rechnungen drei', 'Other forms of the words:', 'Rechnung eins']);
    expect(await ask(1)).toEqual(['3 sections match "Rechnungen" #t (first 1 shown):', 'Rechnungen drei']);
  });

  it('leaves them out for a quoted word and where the case counts', async () => {
    expect(await lines({ query: '"Rechnungen"' })).toEqual(['2: Rechnungen offen']);
    expect(await lines({ query: 'Rechnungen', case_sensitive: true })).toEqual(['2: Rechnungen offen']);
  });
});

describe('a regular expression of a model', () => {
  it('runs where the host can stop it, with and without tags, and says when it was stopped', async () => {
    const seen: string[] = [];
    const matchLines: VaultToolDeps['matchLines'] = async (text, regex) => {
      seen.push(text);
      if (regex.source === '(a+)+$') {
        throw new Error('too slow');
      }
      return [0];
    };
    const deps = { getSearchProvider: () => provider, getTaskProvider: () => null, getConfig: () => ({ mcp: { yolo: false } }), matchLines };
    const vault = { listVaults: () => [{ id: 'notes', name: 'Notes', path: '/n', exists: true, active: true }], getActiveVaultId: () => 'notes', listMarkdownFiles: async () => ['a.md'], readFile: async () => ({ content: 'first\nsecond', modifiedMs: 1 }), ...NO_LINKS };
    const set = new VaultTools({ ...deps, vault } as unknown as VaultToolDeps);
    expect(await search(set, { query: 'f.+', regex: true })).toContain('1: first');
    expect(await search(set, { query: 'f.+', regex: true, tags: ['t'] })).toContain('3 sections match');
    expect(seen).toEqual(['first\nsecond', 'Upper\nRed Fox jumps', 'lower\na fox, a red one', '\nx']);
    expect(await search(set, { query: '(a+)+$', regex: true })).toContain('too slow');
  });
});

describe('vault_search where no host has a tag index (Drey Service)', () => {
  it('gives that reason and offers no tags filter', async () => {
    const set = tools(undefined);
    const text = await search(set, { tags: ['t'] });
    expect(text).toContain('no tag index');
    expect(text).not.toContain('Tags plugin');
    const def = set.list().find((tool) => tool.name === 'vault_search')!;
    expect(def.description).not.toContain('tags');
    expect(Object.keys(def.inputSchema.properties)).not.toContain('tags');
    expect(Object.keys(tools(() => provider).list().find((tool) => tool.name === 'vault_search')!.inputSchema.properties)).toContain('tags');
  });
});

describe('a model asking before the first index round', () => {
  const late = (failed: string[] = []) => {
    let built = false;
    let finish: () => void = () => undefined;
    const round = new Promise<void>((resolve) => (finish = resolve));
    const whenIndexed = async (): Promise<string[]> => (await round, (built = true), failed);
    return {
      finish: () => finish(),
      search: { whenIndexed, search: async () => (built ? SECTIONS : []) } as unknown as SectionSearchProvider,
      tasks: { whenIndexed, query: async () => (built ? [{ vaultId: 'notes', path: 'a.md', text: 'alpha' }] : []) } as unknown as TaskQueryProvider,
    };
  };

  it('waits for it in vault_search and tasks_list', async () => {
    const index = late();
    const set = tools(() => index.search, () => index.tasks);
    const sections = search(set, { tags: ['t'] });
    const tasks = set.call('tasks_list', {});
    index.finish();
    expect(await sections).toContain('a.md:1');
    expect((await tasks).content[0]!.text).toContain('alpha');
  });

  it('stops waiting when the turn is cancelled', async () => {
    const set = tools(() => late().search, () => late().tasks);
    for (const [name, args] of [['vault_search', { tags: ['t'] }], ['tasks_list', {}]] as const) {
      const turn = new AbortController();
      const call = set.call(name, args, { signal: turn.signal });
      turn.abort();
      await expect(call).rejects.toThrow();
    }
  });

  it('says which vault could not be indexed', async () => {
    const index = late(['notes']);
    index.finish();
    const set = tools(() => index.search, () => index.tasks);
    expect(await search(set, { tags: ['t'] })).toContain('[vault "Notes" could not be indexed');
    expect((await set.call('tasks_list', {})).content[0]!.text).toContain('[vault "Notes" could not be indexed');
  });
});

describe('a vault closed to the caller', () => {
  it('is neither waited for nor named, though it could not be indexed', async () => {
    const whenIndexed = async (): Promise<string[]> => ['notes'];
    const set = tools(
      () => ({ whenIndexed, search: async () => SECTIONS }) as unknown as SectionSearchProvider,
      () => ({ whenIndexed, query: async () => [] }) as unknown as TaskQueryProvider,
    );
    const access = { vaults: { notes: { source: 'main', pia: { default: 'none' as const } } } };
    for (const [name, args] of [['vault_search', { tags: ['t'] }], ['tasks_list', {}]] as const) {
      expect((await set.call(name, args, { access })).content[0]!.text).not.toContain('could not be indexed');
    }
  });
});

describe('vault_search with a regular expression', () => {
  const set = tools(() => provider);

  it('reads it as Find does: in Unicode mode', async () => {
    expect(await search(set, { tags: ['t'], query: '\\p{Lu}pper', regex: true, case_sensitive: true })).not.toContain('No match');
    expect(await search(set, { query: 'a(', regex: true })).toContain('not a valid regular expression');
  });
});
