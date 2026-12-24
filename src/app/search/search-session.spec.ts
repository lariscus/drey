/**
 * The Find panel's search run: the "Look in" rows, the paged result (D-163) and the stored scope.
 */
import { describe, expect, it, vi } from 'vitest';
import type {
  DreyPluginApi,
  SectionSearchPageRequest,
  SectionSearchScope,
  TagSearchHit,
  TagSearchQuery,
} from '../../../shared/plugin-api/renderer';
import { pageWholeResult } from '../../../shared/section-search-page';
import { parsePrefs } from './search-prefs';
import { createSearchSession, FIND_PAGE_SIZE } from './search-session';

function hit(path: string, vaultId: string, line = 3): TagSearchHit {
  return { path, line, heading: 'H', snippet: 'alpha', text: `alpha ${path}`, vaultId };
}

interface Fake {
  api: DreyPluginApi;
  searchSections: ReturnType<typeof vi.fn>;
  /** What the main side holds: the fake pages it like the host's fallback does. */
  disk: TagSearchHit[];
  /** Open notes git ignores, by path. */
  ignored: string[];
  dirty: Array<{ kind: string; dirty: boolean; vaultId: string; path: string; name: string; buffer: string }>;
}

function fakeApi(notes?: string): Fake {
  const dirty: Fake['dirty'] = [];
  const ignored: string[] = [];
  const disk = [hit('a.md', 'v1'), hit('b.md', 'v2'), hit('c.md', 'v3')];
  const searchSections = vi.fn(
    async (_query: TagSearchQuery, searchScope: SectionSearchScope | undefined, page: SectionSearchPageRequest) =>
      pageWholeResult(
        disk.filter((h) => (searchScope?.kind === 'vaults' ? searchScope.vaultIds.includes(h.vaultId!) : searchScope?.kind !== 'vault' || h.vaultId === searchScope.vaultId)),
        page,
        () => 'chats',
      ),
  );
  const api = {
    vault: {
      listVaults: async () => [
        { id: 'v1', name: 'Drey notes', active: false },
        { id: 'v2', name: 'Work notes', active: true },
        { id: 'v3', name: 'Private', active: false },
      ].map((vault) => (vault.id === notes ? { ...vault, notes: true as const } : vault)),
      onChanged: () => () => undefined,
    },
    search: { searchSectionsPage: searchSections },
    backend: {
      invoke: async (method: string, payload: { notes: { path: string }[] }) =>
        method === 'ignored-notes' ? payload.notes.filter(({ path }) => ignored.includes(path)) : {},
    },
    documents: { list: () => dirty, active: () => null, onChange: () => () => undefined },
    appConfig: { get: async () => ({ templates: { dir: 'templates', promptsDir: 'templates/prompts' } }) },
  } as unknown as DreyPluginApi;
  return {
    api,
    searchSections,
    disk,
    dirty,
    ignored,
  };
}

describe('with a notes folder beside the project (ADR-0149)', () => {
  it('*This folder* searches both, and not the project’s other folders', async () => {
    const fake = fakeApi('v3');
    const session = createSearchSession(fake.api);
    await settle();
    session.state.queryText = 'alpha';
    await session.run();
    expect(session.state.hits.map((h) => h.vaultId)).toEqual(['v2', 'v3']);
    expect(session.withNotes()).toBe(true);
  });
});

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe('the stored scope', () => {
  it('reads a stored project scope as the vault scope', () => {
    expect(parsePrefs('{"scope":"project"}').scope).toBe('vault');
  });
});

describe('a search while another one runs', () => {
  it('throws the late answer of the earlier one away', async () => {
    const fake = fakeApi();
    const session = createSearchSession(fake.api);
    await settle();
    let late: () => void = () => undefined;
    fake.searchSections.mockReturnValueOnce(new Promise((resolve) => (late = () => resolve({ hits: [hit('late.md', 'v2')], total: 1, files: 1 }))));
    session.state.queryText = 'alp';
    const first = session.run();
    await settle();
    session.state.queryText = 'alpha';
    await session.run();
    late();
    await first;
    expect(session.state.hits.map((h) => h.path)).toEqual(['b.md']);
    expect(session.listIsCurrent()).toBe(true);
  });
});

describe('a paged search (D-163)', () => {
  /** v2 (the active vault) holds `count` hits in files `n-0000.md` …, one hit each. */
  function manyHits(fake: Fake, count: number): void {
    fake.disk.length = 0;
    for (let i = 0; i < count; i++) {
      fake.disk.push(hit(`n-${String(i).padStart(4, '0')}.md`, 'v2', 1));
    }
  }

  it('loads the first page, says how many there are, and loads the rest on request', async () => {
    const fake = fakeApi();
    manyHits(fake, FIND_PAGE_SIZE * 2 + 5);
    const session = createSearchSession(fake.api);
    await settle();
    session.state.queryText = 'alpha';
    await session.run();
    expect(session.state.hits).toHaveLength(FIND_PAGE_SIZE);
    expect(session.state.total).toBe(FIND_PAGE_SIZE * 2 + 5);
    expect(session.state.files).toBe(FIND_PAGE_SIZE * 2 + 5);
    expect(session.state.hits[0]).not.toHaveProperty('text');
    expect(session.hasMore()).toBe(true);

    await session.loadMore();
    await session.loadMore();
    expect(session.hasMore()).toBe(false);
    expect(session.state.hits.map((h) => h.path)).toEqual(fake.disk.map((h) => h.path));
    await session.loadMore();
    expect(fake.searchSections).toHaveBeenCalledTimes(3);
  });

  it('keeps an unsaved buffer’s hit at its place, held back until its page has come', async () => {
    const fake = fakeApi();
    manyHits(fake, FIND_PAGE_SIZE + 10);
    fake.dirty.push({ kind: 'text', dirty: true, vaultId: 'v2', path: 'zzz.md', name: 'zzz.md', buffer: '# Z\n\nalpha\n' });
    const session = createSearchSession(fake.api);
    await settle();
    session.state.queryText = 'alpha';
    await session.run();
    expect(session.state.total).toBe(FIND_PAGE_SIZE + 11);
    expect(session.state.hits.some((h) => h.path === 'zzz.md')).toBe(false);
    await session.loadMore();
    expect(session.state.hits.at(-1)).toMatchObject({ path: 'zzz.md', unsaved: true });
    expect(session.state.hits).toHaveLength(FIND_PAGE_SIZE + 11);
  });

  it('does not find an unsaved note git ignores, as it does not find the saved one', async () => {
    const fake = fakeApi();
    manyHits(fake, 1);
    const tab = { kind: 'text', dirty: true, vaultId: 'v2', buffer: 'alpha\n' };
    fake.dirty.push({ ...tab, path: 'out/copy.md', name: 'copy.md' }, { ...tab, path: 'new.md', name: 'new.md' });
    fake.ignored.push('out/copy.md');
    const session = createSearchSession(fake.api);
    await settle();
    session.state.queryText = 'alpha';
    await session.run();
    expect(session.state.hits.map((h) => h.path)).toEqual(['n-0000.md', 'new.md']);
    expect(fake.searchSections.mock.calls[0]![2]).toMatchObject({ exclude: [{ vaultId: 'v2', path: 'new.md' }] });
    expect((await session.unsavedTabs()).map((open) => open.path)).toEqual(['new.md']);
  });

  it('exports every hit with its text, read in pages, not the loaded snippets alone', async () => {
    const fake = fakeApi();
    manyHits(fake, 1200);
    const session = createSearchSession(fake.api);
    await settle();
    session.state.queryText = 'alpha';
    await session.run();
    fake.searchSections.mockClear();
    const hits = await session.allHitsWithText();
    expect(hits).toHaveLength(1200);
    expect(hits[1199].text).toBe('alpha n-1199.md');
    const pages = fake.searchSections.mock.calls.map((call) => call[2] as SectionSearchPageRequest);
    expect(pages.map((page) => [page.offset, page.limit, page.withText])).toEqual([
      [0, 500, true],
      [500, 500, true],
      [1000, 500, true],
    ]);
  });
});
