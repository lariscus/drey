/**
 * The Search panel's model: the query, the persisted choices, the hits of
 * the last run and the run itself. No DOM -- the panel, the replace flow
 * and the summary all read and change this one object and re-render
 * through `subscribe`.
 */
import type {
  DreyPluginApi,
  OpenDocumentInfo,
  SectionHit,
  SectionSearchPageRequest,
  SectionSearchScope,
  TagSearchHit,
  TagSearchQuery,
} from '../../../shared/plugin-api/renderer';
import {
  buildTextMatcher,
  chatsDirsOf,
  filterChatHits,
  runTagSearch,
} from '../../../shared/section-search/search';
import { frontVaultIds } from '../../../shared/front-vaults';
import { sectionRecordsFor } from '../../../shared/section-search/section-records';
import { mergeLoadedHits, searchOpenBuffers } from './hit-list';
import { unsavedNotes } from '../../../shared/note-changes/open-tab-changes';
import { loadPrefs, savePrefs, type SearchPrefs } from './search-prefs';

/** Hits per page the panel loads (D-163). */
export const FIND_PAGE_SIZE = 100;
/** Hits per page an export reads, the most a page may hold. */
const EXPORT_PAGE_SIZE = 500;

const frontScope = (ids: readonly string[]): SectionSearchScope => (ids.length === 1 ? { kind: 'vault', vaultId: ids[0]! } : { kind: 'vaults', vaultIds: ids });

/** One vault / all run: what its next page asks for, and what came so far. */
interface Paging {
  readonly query: TagSearchQuery;
  readonly scope: SectionSearchScope | undefined;
  readonly request: SectionSearchPageRequest;
  /** The dirty tabs' hits, searched here in their buffers. */
  readonly buffer: readonly SectionHit[];
  readonly disk: SectionHit[];
  total: number;
  files: number;
}

/** The plugin backend's `index-state`. */
interface IndexReply {
  readonly building?: boolean;
  readonly unread?: readonly string[];
  readonly ignoresSome?: boolean;
}

export interface SearchState {
  queryTags: string[];
  queryText: string;
  replacement: string;
  /** The hits loaded so far, in order (path, vault, line); snippets only off the file scope. */
  hits: SectionHit[];
  /** Hits in the whole result (D-163: more than `hits` while pages remain). */
  total: number;
  /** Files in the whole result. */
  files: number;
  searching: boolean;
  ran: boolean;
  /** The text of the last run; what the field holds beyond it is not searched yet. */
  ranText: string;
  /** The index's first round is not through: the last run's result is not all there. */
  indexing: boolean;
  /** What of the last run's vaults could not be read, by name. */
  unread: readonly string[];
  /** The last run's vaults hold files that Git ignores: they were not searched. */
  ignoresSome: boolean;
  /** Matcher / provider error, surfaced instead of a silent empty list. */
  error: string | null;
  /** What the last replace left alone, shown above the hits until the next run. */
  notice: string | null;
}

export interface SearchSession {
  /** Mutable; call `persistPrefs()` after a change. */
  readonly prefs: SearchPrefs;
  /** Mutable; call `notify()` after a change. */
  readonly state: SearchState;
  /** File groups the user folded; a fresh result set starts unfolded. */
  readonly collapsedFiles: Set<string>;
  persistPrefs(): void;
  subscribe(listener: () => void): () => void;
  notify(): void;
  activeVaultId(): string | null;
  /** Whether *This folder* covers the notes folder too. */
  withNotes(): boolean;
  /** Whether there is no folder to search: Drey has no workspace yet. */
  noWorkspace(): boolean;
  /** A vault's name, for a hit of another vault; the id while the list does not know it. */
  vaultName(vaultId: string): string;
  hasQuery(): boolean;
  currentQuery(): TagSearchQuery;
  /** The focused document when it is a text tab, else null. */
  activeTextDoc(): ReturnType<DreyPluginApi['documents']['active']>;
  run(): Promise<void>;
  /** What the vault / all scope covers, for the backend; undefined while the vaults are not known. */
  diskScope(): SectionSearchScope | undefined;
  /** The tabs with unsaved text a replace in the vault / all scope covers, as the hit list does. */
  unsavedTabs(): Promise<readonly OpenDocumentInfo[]>;
  /** Whether the last run has disk hits not loaded yet (D-163). */
  hasMore(): boolean;
  /** Loads the next page of the last run; a no-op while one loads or none remains. */
  loadMore(): Promise<void>;
  /** Every hit of the last run with its full text, read page by page (Export). */
  allHitsWithText(): Promise<TagSearchHit[]>;
  /** Empties the query and the results. */
  clear(): void;
}

export function createSearchSession(api: DreyPluginApi): SearchSession {
  const prefs = loadPrefs();
  const listeners = new Set<() => void>();
  const notify = (): void => {
    for (const listener of [...listeners]) {
      listener();
    }
  };

  // Hits of another vault are labelled with it, so a switch re-renders.
  let activeVaultId: string | null = null;
  /** What *This folder* covers: the active vault, with the notes folder beside it. */
  let front: readonly string[] = [];
  let vaults: readonly { readonly id: string; readonly name: string }[] = [];
  let vaultsKnown = false;
  let chatsDirs: ReadonlyMap<string, string> = new Map();
  const refreshVaults = (): void => {
    void api.vault
      .listVaults()
      .then((list) => {
        vaults = list;
        vaultsKnown = true;
        chatsDirs = chatsDirsOf(list);
        activeVaultId = list.find((v) => v.active)?.id ?? null;
        front = frontVaultIds(list);
        notify();
      })
      .catch(() => undefined);
  };
  refreshVaults();
  api.vault.onChanged(refreshVaults);

  const state: SearchState = {
    queryTags: [],
    queryText: '',
    replacement: '',
    hits: [],
    total: 0,
    files: 0,
    searching: false,
    ran: false,
    ranText: '',
    indexing: false,
    unread: [],
    ignoresSome: false,
    error: null,
    notice: null,
  };
  const hasQuery = (): boolean => state.queryTags.length > 0 || state.queryText.trim() !== '';

  const currentQuery = (): TagSearchQuery => ({
    tags: state.queryTags,
    text: state.queryText.trim(),
    match: {
      caseSensitive: prefs.matchCase,
      wholeWord: prefs.wholeWord,
      regex: prefs.regex,
    },
  });

  const activeTextDoc = (): ReturnType<typeof api.documents.active> => {
    const doc = api.documents.active();
    return doc !== null && doc.kind === 'text' ? doc : null;
  };

  /**
   * The open tabs whose unsaved text takes part in a vault / all
   * search; `inScope` narrows them to the scope's vaults (null = every vault).
   */
  const dirtyDocs = (inScope: ReadonlySet<string> | null): Promise<OpenDocumentInfo[]> =>
    unsavedNotes(api, (vaultId) => inScope === null || inScope.has(vaultId));

  /** The vaults the vault / all scope covers; null = every vault. */
  const vaultsInScope = (): ReadonlySet<string> | null =>
    prefs.scope === 'all' ? null : new Set(front);

  const diskScope = (): SectionSearchScope | undefined =>
    prefs.scope === 'all' ? { kind: 'all' } : front.length > 0 ? frontScope(front) : undefined;

  const unsavedTabs = async (): Promise<readonly OpenDocumentInfo[]> => {
    const tabs = await dirtyDocs(vaultsInScope());
    return tabs.filter(
      ({ path, vaultId }) =>
        filterChatHits([{ path, vaultId: vaultId ?? undefined }], prefs.includeChats, chatsDirs).length > 0,
    );
  };

  /** The paged result of the last vault / all run; null for a file-scope run. */
  let paging: Paging | null = null;
  /** Bumped by every run, so a page that answers after a newer run is dropped. */
  let runToken = 0;
  let loadingMore = false;

  const tellIndex = (index: IndexReply): void => {
    state.indexing = index.building === true;
    state.unread = index.unread ?? [];
    state.ignoresSome = index.ignoresSome === true;
  };

  const resetHits = (): void => {
    runToken++;
    paging = null;
    state.hits = [];
    tellIndex({});
    state.total = 0;
    state.files = 0;
  };

  /** Shows the loaded pages with the buffer hits in their place; the counts cover the whole result. */
  const showPaged = (p: Paging): void => {
    const complete = p.disk.length >= p.total;
    state.hits = mergeLoadedHits(p.disk, p.buffer, complete);
    state.total = p.total + p.buffer.length;
    state.files = p.files + new Set(p.buffer.map((h) => `${h.vaultId ?? ''} ${h.path}`)).size;
  };

  const hasMore = (): boolean => paging !== null && paging.disk.length < paging.total;

  const loadMore = async (): Promise<void> => {
    const p = paging;
    if (p === null || loadingMore || !hasMore()) {
      return;
    }
    loadingMore = true;
    const token = runToken;
    try {
      const page = await api.search.searchSectionsPage(p.query, p.scope, {
        ...p.request,
        offset: p.disk.length,
        limit: FIND_PAGE_SIZE,
      });
      if (token !== runToken) {
        return;
      }
      p.disk.push(...page.hits);
      p.total = page.total;
      p.files = page.files;
      showPaged(p);
    } catch (error) {
      state.error = error instanceof Error ? error.message : String(error);
    } finally {
      loadingMore = false;
      notify();
    }
  };

  /**
   * Every hit of the last run with its text (Export): file scope has them
   * already; otherwise the disk hits are read page by page with their
   * text and the buffer hits folded in.
   */
  const allHitsWithText = async (): Promise<TagSearchHit[]> => {
    const p = paging;
    if (p === null) {
      return state.hits.filter((hit): hit is TagSearchHit => hit.text !== undefined);
    }
    const disk: SectionHit[] = [];
    for (;;) {
      const page = await api.search.searchSectionsPage(p.query, p.scope, {
        ...p.request,
        offset: disk.length,
        limit: EXPORT_PAGE_SIZE,
        withText: true,
      });
      disk.push(...page.hits);
      if (page.hits.length === 0 || disk.length >= page.total) {
        break;
      }
    }
    return mergeLoadedHits(disk, p.buffer, true).map((hit) => ({ ...hit, text: hit.text ?? '' }));
  };

  /** What the index behind a scope does not hold; no answer reads as a complete one. */
  const indexState = async (scope: SectionSearchScope | undefined): Promise<IndexReply> => {
    try {
      return ((await api.backend.invoke('index-state', { scope })) as IndexReply | undefined) ?? {};
    } catch {
      return {};
    }
  };

  /** Runs the query again once the index is built, unless a newer run or a cleared field replaced it. */
  const runWhenBuilt = (token: number, scope: SectionSearchScope | undefined): void => {
    void Promise.resolve(api.backend.invoke('index-ready', { scope }))
      .then(() => (token === runToken ? run() : undefined))
      .catch(() => undefined);
  };

  /** Ends a run that cannot search: the reason shows instead of an empty list. */
  const refuse = (message: string): void => {
    state.error = message;
    resetHits();
    state.ran = true;
    notify();
  };

  const run = async (): Promise<void> => {
    state.notice = null;
    state.ranText = state.queryText.trim();
    if (!hasQuery()) {
      resetHits();
      state.ran = false;
      state.error = null;
      notify();
      return;
    }
    const matcher = buildTextMatcher(currentQuery());
    if (!matcher.ok) {
      refuse(matcher.error);
      return;
    }
    const runScope = prefs.scope;
    if (runScope === 'file' && activeTextDoc() === null) {
      refuse('Open a text document to search the file scope.');
      return;
    }
    state.searching = true;
    state.error = null;
    notify();
    try {
      if (runScope === 'file') {
        runToken++;
        paging = null;
        tellIndex({});
        const doc = activeTextDoc();
        state.hits =
          doc === null
            ? []
            : runTagSearch(sectionRecordsFor(doc.path, doc.buffer), currentQuery()).map((h) => ({
                ...h,
                vaultId: doc.vaultId ?? undefined,
              }));
        state.total = state.hits.length;
        state.files = state.hits.length > 0 ? 1 : 0;
        state.ran = true;
      } else {
        const token = ++runToken;
        const query = currentQuery();
        const inScope = vaultsInScope();
        const searchScope = diskScope();
        const dirty = await dirtyDocs(inScope);
        // Asked before the page: a round that ends in between only costs a second run.
        const index = await indexState(searchScope);
        if (token !== runToken) {
          return;
        }
        // D-163: the disk hits come in pages of snippets; the dirty tabs'
        // files are left out there and searched here in their buffers.
        // Chats stay indexed; the panel lists them only on request.
        const request: SectionSearchPageRequest = {
          ...(prefs.includeChats ? {} : { excludeChats: true }),
          ...(dirty.length > 0
            ? { exclude: dirty.map((d) => ({ vaultId: d.vaultId ?? '', path: d.path })) }
            : {}),
        };
        const buffer = filterChatHits(searchOpenBuffers(dirty, query), prefs.includeChats, chatsDirs);
        const page = await api.search.searchSectionsPage(query, searchScope, {
          ...request,
          offset: 0,
          limit: FIND_PAGE_SIZE,
        });
        if (token !== runToken) {
          return;
        }
        paging = { query, scope: searchScope, request, buffer, disk: [...page.hits], total: page.total, files: page.files };
        showPaged(paging);
        state.ran = true;
        tellIndex(index);
        if (state.indexing) {
          runWhenBuilt(token, searchScope);
        }
      }
    } catch (error) {
      // A rejected search (e.g. the tags backend is gone) is a message,
      // never a silent empty panel.
      state.error = error instanceof Error ? error.message : String(error);
      resetHits();
    } finally {
      state.searching = false;
      notify();
    }
  };

  return {
    prefs,
    state,
    collapsedFiles: new Set<string>(),
    persistPrefs: () => savePrefs(prefs),
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    notify,
    activeVaultId: () => activeVaultId,
    withNotes: () => front.length > 1,
    noWorkspace: () => vaultsKnown && vaults.length === 0,
    diskScope,
    vaultName: (vaultId) => vaults.find((vault) => vault.id === vaultId)?.name ?? vaultId,
    hasQuery,
    currentQuery,
    activeTextDoc,
    run,
    unsavedTabs,
    hasMore,
    loadMore,
    allHitsWithText,
    clear: () => {
      state.queryTags = [];
      state.queryText = '';
      state.ranText = '';
      resetHits();
      state.ran = false;
      state.error = null;
      state.notice = null;
      notify();
    },
  };
}
