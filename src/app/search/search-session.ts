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
import { chatsDirsOf, filterChatHits, patternError } from '../../../shared/section-search';
import { frontVaultIds } from '../../../shared/front-vaults';
import { inHitOrder } from '../../../shared/section-search-page';
import { mergeLoadedHits } from './hit-list';
import { NoteTexts } from './note-texts';
import { unsavedNotes } from '../../../shared/note-changes/open-tab-changes';
import { loadPrefs, savePrefs, type SearchPrefs } from './search-prefs';

/** Hits per page the panel loads (D-163). */
export const FIND_PAGE_SIZE = 100;
/** Hits per page an export reads, the most a page may hold. */
const EXPORT_PAGE_SIZE = 500;
/** How long the typing rests before a search runs. */
export const LIVE_AFTER_MS = 150;
/** After this long with one letter in the field, the empty list says that Enter searches; while typing on it stays quiet. */
export const HINT_AFTER_MS = 800;
/** In these scripts one sign is a word. */
const ONE_SIGN_WORDS = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;

const words = (error: unknown): string => (error instanceof Error ? error.message : String(error));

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
  /** The list holds an answer (which may be empty). */
  ran: boolean;
  /** The typing stopped at one letter, which is not searched by itself. */
  waitsForEnter: boolean;
  /** Counts up whenever the hits are other ones, so that the panel draws them anew only then. */
  revision: number;
  /** What the list answers: the query, the options and the scope. */
  answers: string;
  /** The index's first round is not through: the last run's result is not all there. */
  indexing: boolean;
  /** What of the last run's vaults could not be read, by name. */
  unread: readonly string[];
  /** The last run's vaults hold files that Git ignores: they were not searched. */
  ignoresSome: boolean;
  /** Why the last search has no answer, shown in the place of the list. */
  error: string | null;
  /** Why the pattern in the field cannot be used yet; the list of before stands while it is being written. */
  unfinished: string | null;
  /** What the last replace left alone, shown until the next run. */
  notice: string | null;
}

export interface SearchSession {
  /** Mutable; call `persistPrefs()` after a change. */
  readonly prefs: SearchPrefs;
  /** Mutable; call `notify()` after a change. */
  readonly state: SearchState;
  /** Notes the owner folded; they stay folded over new hits. */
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
  /** The field changed: searches once the typing rests, if there is enough to search for. */
  typed(): void;
  /** Whether the field holds enough to be searched while it is typed: two letters, one sign of Chinese or Japanese, or a tag. */
  enough(): boolean;
  /** Whether the list answers what the field and the switches say now. Replace changes only what the list shows. */
  listIsCurrent(): boolean;
  /** The text of the open note the list was made from. */
  searchedText(): string | null;
  /** How the index behind the scope stands now: whether it is still built, and what it could not read, by name. */
  indexNow(): Promise<{ readonly building: boolean; readonly unread: readonly string[] }>;
  /** The text of open notes, searched and changed as it stands. */
  readonly texts: NoteTexts;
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
        state.revision++;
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
    ran: false,
    waitsForEnter: false,
    revision: 0,
    answers: '',
    indexing: false,
    unread: [],
    ignoresSome: false,
    error: null,
    unfinished: null,
    notice: null,
  };
  const texts = new NoteTexts(api.backend);
  const hasQuery = (): boolean => state.queryTags.length > 0 || state.queryText.trim() !== '';

  const currentQuery = (): TagSearchQuery => ({
    tags: state.queryTags,
    text: state.queryText.trim(),
    match: {
      caseSensitive: prefs.matchCase,
      wholeWord: prefs.wholeWord,
      regex: prefs.regex,
      // Replace changes only what he typed, so the list holds nothing else while it is open.
      forms: !prefs.replaceOpen,
    },
  });

  const activeTextDoc = (): ReturnType<typeof api.documents.active> => {
    const doc = api.documents.active();
    return doc !== null && doc.kind === 'text' ? doc : null;
  };

  /** What the field, the switches and the scope ask for, as one word to compare. */
  const asked = (): string => {
    const doc = prefs.scope === 'file' ? activeTextDoc() : null;
    return JSON.stringify([currentQuery(), prefs.scope, prefs.includeChats, doc?.vaultId, doc?.path]);
  };

  const enough = (): boolean => {
    const text = state.queryText.trim();
    return state.queryTags.length > 0 || [...text].length > 1 || ONE_SIGN_WORDS.test(text);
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
  let searchedText: string | null = null;

  const tellIndex = (index: IndexReply): void => {
    state.indexing = index.building === true;
    state.unread = index.unread ?? [];
    state.ignoresSome = index.ignoresSome === true;
  };

  const resetHits = (): void => {
    runToken++;
    state.revision++;
    paging = null;
    state.hits = [];
    tellIndex({});
    state.total = 0;
    state.files = 0;
  };

  /** Shows the loaded pages with the buffer hits in their place; the counts cover the whole result. */
  const showPaged = (p: Paging): void => {
    const complete = p.disk.length >= p.total;
    state.revision++;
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
      if (token === runToken) {
        state.notice = words(error);
      }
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

  /** The open note, searched as it stands in its tab. */
  const inThisNote = async (query: TagSearchQuery, token: number): Promise<void> => {
    const doc = activeTextDoc();
    const hits = doc === null ? [] : await texts.hits(query, [{ vaultId: doc.vaultId ?? '', path: doc.path, text: doc.buffer }]);
    if (token !== runToken) {
      return;
    }
    paging = null;
    searchedText = doc?.buffer ?? null;
    tellIndex({});
    state.hits = hits.map((hit) => ({ ...hit, vaultId: doc?.vaultId ?? undefined }));
    state.total = hits.length;
    state.files = hits.length > 0 ? 1 : 0;
    state.revision++;
  };

  /**
   * The folder or the whole workspace. The hits of the files come in pages; the notes with unsaved text are left out
   * there and searched in their tabs. Chats stay indexed and are listed only on request.
   */
  const inTheFiles = async (query: TagSearchQuery, token: number): Promise<void> => {
    const scope = diskScope();
    const dirty = await dirtyDocs(vaultsInScope());
    // Asked before the page: a round that ends in between only costs a second run.
    const index = await indexState(scope);
    const notes = dirty.map((tab) => ({ vaultId: tab.vaultId ?? '', path: tab.path, text: tab.buffer }));
    const request: SectionSearchPageRequest = {
      ...(prefs.includeChats ? {} : { excludeChats: true }),
      ...(notes.length > 0 ? { exclude: notes.map(({ vaultId, path }) => ({ vaultId, path })) } : {}),
    };
    if (token !== runToken) {
      return;
    }
    const [inTabs, page] = await Promise.all([
      texts.hits(query, notes),
      api.search.searchSectionsPage(query, scope, { ...request, offset: 0, limit: FIND_PAGE_SIZE }),
    ]);
    if (token !== runToken) {
      return;
    }
    const buffer = filterChatHits(inTabs, prefs.includeChats, chatsDirs).map((hit) => ({ ...hit, unsaved: true }));
    paging = { query, scope, request, buffer, disk: [...page.hits], total: page.total, files: page.files };
    showPaged(paging);
    tellIndex(index);
    if (state.indexing) {
      runWhenBuilt(token, scope);
    }
  };

  let resting: number | undefined;

  /** What an empty field shows: nothing. */
  const empty = (): void => {
    resetHits();
    Object.assign(state, { ran: false, answers: '', error: null, unfinished: null, notice: null });
    notify();
  };

  /** The list of before stands until the new one is complete; an answer that comes after a newer run is thrown away. */
  const run = async (): Promise<void> => {
    window.clearTimeout(resting);
    if (!hasQuery()) {
      empty();
      return;
    }
    const query = currentQuery();
    const answers = asked();
    const token = ++runToken;
    let error = patternError(query);
    if (error === null) {
      try {
        await (prefs.scope === 'file' ? inThisNote(query, token) : inTheFiles(query, token));
      } catch (reason) {
        error = words(reason);
      }
    }
    if (token !== runToken) {
      return;
    }
    if (error !== null) {
      resetHits();
    }
    // Typed on meanwhile: what the field holds now may be half a pattern.
    const unfinished = answers === asked() ? null : patternError(currentQuery());
    Object.assign(state, { ran: true, answers, error, unfinished, notice: null });
    notify();
  };

  const typed = (): void => {
    window.clearTimeout(resting);
    state.waitsForEnter = false;
    state.unfinished = patternError(currentQuery());
    if (!hasQuery()) {
      empty();
    } else if (enough() && state.unfinished === null) {
      resting = window.setTimeout(() => void run(), LIVE_AFTER_MS);
    } else if (!enough()) {
      resting = window.setTimeout(() => {
        state.waitsForEnter = true;
        notify();
      }, HINT_AFTER_MS);
    }
    notify();
  };

  // *Note* means the note in front, so the list follows it.
  api.documents.onChange((event) => {
    if (event.type === 'active-changed' && prefs.scope === 'file' && state.ran && state.answers !== asked() && enough()) {
      void run();
    }
  });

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
    typed,
    enough,
    listIsCurrent: () => state.ran && state.error === null && state.answers === asked(),
    searchedText: () => searchedText,
    indexNow: async () => {
      const { building = false, unread = [] } = await indexState(diskScope());
      return { building, unread };
    },
    texts,
    unsavedTabs,
    hasMore,
    loadMore,
    allHitsWithText,
    clear: () => {
      state.queryTags = [];
      state.queryText = '';
      window.clearTimeout(resting);
      empty();
    },
  };
}
