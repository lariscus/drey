import { DestroyRef, Injectable, effect, inject, untracked } from '@angular/core';
import { DocKindRegistry } from '../plugin-host';
import type { PaneLayoutSnapshot } from '../panes';
import { DEFAULT_VIEW_ID, PaneService } from '../panes';
import { EditorService, docKey } from '../services/editor.service';
import { HomeViewRouter } from '../services/home-view-router.service';
import { LogService } from '../services/log.service';
import type { SessionBackup, VaultStatus } from '../../../shared/ipc-api';
import { VaultService } from '../vault';
import { ViewService } from '../views';
import { SESSION_KEY, WorkspaceService, backupsNamedIn, copiesNamedOutside } from '../workspace';
import { ipcErrorMessage } from '../../../shared/ipc-error';
import { externalDocKey } from '../../../shared/external-open';
import { i18n } from '../../../shared/i18n';
import { type OpenDoc, baseName, fileNameOf, holdsUnsavedText, isDirty } from '../services/open-doc';
import { DebouncedTask } from '../services/debounced-task';
import { InputHold } from './input-hold';
import { keptMeta, keptOver } from './kept-text';
import { ReleasedBackups } from './released-backups';
import { isExternalTab, isTextTab, type ExternalTab, type SessionSnapshot, type SessionTab, type TextTab } from './session-snapshot';
import { dropUnsavedIn, giveUpIn, unsavedIn } from './closed-session';
import { EMPTY_LAYOUT, isBrokenList, keepUnreadList, keyOf, readStoredSession, unnamedBackups, type StoredSession } from './stored-session';
import { readTabs, type ReadTab, type TabReads } from './tab-reads';
import { copyOf, isFolderMissing, standingOf, withWaiting, type Layouts } from './waiting-tabs';
import { TabsComingBack } from '../services/tabs-coming-back';

const LAYOUT_DEBOUNCE = 400;
const BACKUP_DEBOUNCE = 700;
/** Typing without a pause does not put either off for longer. */
const MAX_WAIT = 3000;

/** A tab that could not be given back now and is tried again: its unsaved text is still there. */
const WAITS = Symbol('waits');
/** The key a tab opened under, or null when it did not. */
type Reopened = string | typeof WAITS | null;

const reachableOf = (folders: readonly VaultStatus[]): Set<string> => new Set(folders.filter((folder) => folder.exists).map((folder) => folder.id));

/**
 * Restores the editor to the exact layout it had on the previous launch
 * (ADR-0043): the pane split tree, which tabs sit in which pane, the active
 * tab, the focused pane -- and the *content* of tabs that were never saved
 * anywhere, Notepad++-style.
 *
 * The layout + tab list is small per-machine window state, so it lives in
 * `localStorage['drey.session']` next to the dock layout. Only unsaved
 * buffer text needs a real file (it can be large and must not be lost); the
 * main process keeps those under `<userData>/session-backups/`.
 *
 * `App` calls `restore()` once at startup, after the folders and config are
 * known (whether the folders are there or not) and before the "open today's note" fallback. Persistence then runs
 * off a single effect for the rest of the session.
 */
@Injectable({ providedIn: 'root' })
export class SessionService {
  private readonly editor = inject(EditorService);
  private readonly panes = inject(PaneService);
  private readonly views = inject(ViewService);
  private readonly homeViews = inject(HomeViewRouter);
  private readonly docKinds = inject(DocKindRegistry);
  private readonly vault = inject(VaultService);
  private readonly log = inject(LogService);

  /** path -> backup id, for tabs whose text is only in a backup file. */
  private readonly backupIds = new Map<string, string>();
  /** Backup ids currently written to disk -- diffed each save to prune stale ones. */
  private written = new Set<string>();
  private readonly released = new ReleasedBackups();
  /**
   * Tabs that cannot be opened now (their folder is missing, the backup could not be read): they stay in the
   * snapshot, in the places of {@link places}, and their backups on disk, for when they can.
   */
  private parked = new Set<SessionTab>();
  private places: Layouts = {};
  /** The folders that were there when the tabs were last given back. */
  private reachable: ReadonlySet<string> = new Set();
  /** Files that could not be read at this start; their unsaved text was opened instead. */
  private unreadable: string[] = [];

  private ready = false;
  /** The tabs that wait are read or opened now. */
  private isBringingBack = false;
  /** While those that were read open: for a moment nothing is stored. */
  private opening: Promise<void> | null = null;
  private readonly comingBack = inject(TabsComingBack);
  /** The window is about to start over on another workspace: what is stored for this one is final. */
  private leaving = false;
  private readonly input = new InputHold();
  private readonly layoutSave = new DebouncedTask(() => this.saveLayoutNow(), LAYOUT_DEBOUNCE, MAX_WAIT);
  private readonly backupSave = new DebouncedTask(() => void this.flushNow(), BACKUP_DEBOUNCE, MAX_WAIT);

  private readonly gone = new AbortController();

  private get api() {
    return typeof window !== 'undefined' ? window.dreyApi : undefined;
  }

  private readonly workspaces = inject(WorkspaceService);

  /** One session per workspace (ADR-0116): `drey.session:<id>`; plain vaults keep `drey.session`. */
  private key(): string {
    return this.workspaces.storageKey(SESSION_KEY);
  }

  constructor() {
    this.workspaces.keepSession({ leave: () => this.leave(), leaveUnstored: () => this.leaveUnstored(), dropUnsaved: (waiting) => this.dropUnsaved(waiting), waitingTexts: (besides) => this.waitingTexts(besides), stay: () => this.stay(), unsavedIn: (key) => unsavedIn(key, this.api ?? null), dropUnsavedIn: (key, ids) => this.dropUnsavedOf(key, ids) });
    // One subscription to everything that defines "the session": the open
    // documents (buffers, dirty state, kind) and the pane layout. It no-ops
    // until `restore()` has run so the initial re-open doesn't thrash the
    // store.
    effect(() => {
      this.editor.openDocs();
      this.panes.snapshot();
      this.panes.snapshotOtherViews();
      if (!this.ready) {
        return;
      }
      this.layoutSave.schedule();
      this.backupSave.schedule();
    });

    effect(() => {
      this.vault.vaults();
      untracked(() => this.lookForFolders());
    });

    if (typeof window !== 'undefined') {
      const { signal } = this.gone;
      window.addEventListener('beforeunload', () => this.saveLayoutNow(), { signal });
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') {
          void this.flushNow();
        }
      }, { signal });
    }
    // The window itself never destroys it: only a spec does, and the next one must not get this one's saves.
    inject(DestroyRef).onDestroy(() => {
      this.gone.abort();
      this.layoutSave.cancel();
      this.backupSave.cancel();
    });
  }

  /**
   * Rebuilds the previous session. Returns `true` when at least one tab was
   * restored, so `App` can skip its "open today's note" fallback.
   *
   * A tab whose folder is missing waits for it (`waiting-tabs.ts`); one whose folder is no longer registered is dropped,
   * the rest restore. Of a list that is damaged or of another version comes back what can be read
   * (`stored-session.ts`), and the owner is told.
   */
  async restore(): Promise<boolean> {
    let restoredAny = false;
    // The plugins have registered their view presets by now: an active view
    // whose plugin is gone falls back to Notes. While tabs come back, no
    // doc kind or opener may switch views -- the snapshot knows the places.
    this.views.settleStartup();
    await this.workspaces.ready;
    const folders = this.vault.vaults();
    const releaseHomeViews = this.homeViews.suspend();
    try {
      const stored = await this.readStored();
      if (stored !== null) {
        this.comingBack.active.set(true);
        this.places = { ...stored.views, [DEFAULT_VIEW_ID]: stored.layout };
        this.parked = new Set(stored.tabs);
        restoredAny = await this.giveBack(await this.readParked(folders));
        this.log.record('info', `[startup] renderer: session restored (${this.editor.openDocs().length} tabs) in ${Math.round(performance.now())}ms since navigation start`);
        this.tell(stored.whole ? [] : [i18n.t('session.damaged')]);
      }
    } catch (error) {
      // Nothing stored may block the startup.
      this.log.record('error', `the session could not be restored: ${String(error)}`);
    } finally {
      releaseHomeViews();
      this.comingBack.active.set(false);
      this.ready = true;
      void this.pruneReleasedBackups();
    }
    this.lookAgain(folders);
    return restoredAny;
  }

  /** Reads what the parked tabs need whose folder is there; those of a folder that is gone for good leave the list. */
  private async readParked(folders: readonly VaultStatus[], again = false): Promise<ReadTab[]> {
    this.parked = new Set([...this.parked].filter((tab) => standingOf(tab, folders) !== 'gone'));
    const present = [...this.parked].filter((tab) => standingOf(tab, folders) === 'here');
    const reads = await readTabs(present, { api: this.api, isReachable: (vaultId) => this.vault.isReachable(vaultId) }, again);
    // One that does not give its files yet counts as missing: the next look at the folders tries it again.
    const silent = new Set(reads.filter((read) => read.waits).map((read) => read.tab.vaultId));
    this.reachable = new Set([...reachableOf(folders)].filter((id) => !silent.has(id)));
    return reads;
  }

  /**
   * Opens the tabs that were read in their {@link places}, beside the tabs of `standing`, which are open already. One
   * that cannot be opened now stays in {@link parked}. True when the view that is shown holds a tab.
   */
  private async giveBack(reads: readonly ReadTab[], standing: ReadonlySet<string> = new Set()): Promise<boolean> {
    this.unreadable = [];
    const restoredKeys = new Set<string>();
    // One after another: `openFile`'s replacement logic and the pane layout expect order.
    for (const { tab, pre } of reads.filter((read) => !read.waits)) {
      // The key of the doc the restore actually opened: what the layout keeps and D-332's check skips.
      const key = await this.restoreTab(tab, pre).catch((error: unknown) => this.failed(tab, error));
      if (key === WAITS || (key === null && this.mayReturn(tab))) {
        continue;
      }
      this.parked.delete(tab);
      if (key !== null) {
        restoredKeys.add(key);
        if ('pinned' in tab && tab.pinned === true) {
          this.editor.setPinned(key, true);
        }
      }
    }
    return this.placeTabs(this.places, restoredKeys, standing);
  }

  /** Lays the open tabs out in every view; true when the shown one holds a tab. */
  private placeTabs(layouts: Layouts, restoredKeys: ReadonlySet<string>, standing: ReadonlySet<string>): boolean {
    const keep = (p: string): boolean => restoredKeys.has(p) || (standing.has(p) && this.openKey(p) !== null);
    // Each view gets its own layout back (ADR-0089); the active one is
    // the one ViewService restored from its own storage.
    const known = new Set(this.views.views().map((v) => v.id));
    const active = this.views.activeId();
    const others = Object.fromEntries(
      Object.entries(layouts).filter(([id]) => id !== active && known.has(id)),
    );
    this.panes.restoreOtherViews(others, keep);
    let restoredAny = this.panes.restore(layouts[active] ?? EMPTY_LAYOUT, keep);
    // A tab only a vanished view held has no place any more; a document
    // held by no view cannot stay open (ADR-0089).
    const placed = this.panes.allTabKeys();
    for (const key of restoredKeys) {
      if (placed.has(key)) {
        continue;
      }
      const doc = this.editor.docFor(key);
      if (doc !== null && doc.kind === 'text' && isDirty(doc)) {
        // Unsaved text is never closed unasked: it gets a place in the view that is shown.
        this.panes.open(key);
        restoredAny = true;
      } else {
        void this.editor.closeTab(key, { silent: true });
      }
    }
    this.keepOpenedMeanwhile(restoredKeys, placed);
    return restoredAny;
  }

  private tell(about: readonly string[]): void {
    const told = [...about, ...(this.unreadable.length > 0 ? [i18n.t('session.unreadable', { files: this.unreadable.join(', ') })] : [])];
    if (told.length > 0) {
      this.editor.error.set(told.join(' '));
    }
  }

  /** Brings the tabs that wait back once a folder is there that was missing. */
  private lookForFolders(): void {
    if (!this.ready || this.leaving || this.isBringingBack) {
      return;
    }
    const before = this.reachable;
    this.reachable = reachableOf(this.vault.vaults());
    if (this.parked.size > 0 && [...this.reachable].some((id) => !before.has(id))) {
      void this.bringBackWaiting();
    }
  }

  /** After a look at `folders`: what changed about them meanwhile. */
  private lookAgain(folders: readonly VaultStatus[]): void {
    if (this.vault.vaults() !== folders) {
      this.lookForFolders();
    }
  }

  /** Reads first, however long the folder takes: the window works on and stores what is typed. Then the tabs open at once. */
  private async bringBackWaiting(): Promise<void> {
    const folders = this.vault.vaults();
    this.isBringingBack = true;
    try {
      const reads = await this.readParked(folders, true);
      if (this.leaving) {
        this.reachable = new Set(); // Should the window stay after all, it looks again.
      } else if (reads.some((read) => !read.waits)) {
        this.opening = this.openWaiting(reads);
        await this.opening;
      }
    } catch (error) {
      this.log.record('error', `the tabs of a folder that is back could not be opened: ${String(error)}`);
    } finally {
      this.opening = null;
      this.isBringingBack = false;
    }
    this.lookAgain(folders);
  }

  /** Opens them among the tabs that stand, which keep the front. Until then the stored session stays as it is. */
  private async openWaiting(reads: readonly ReadTab[]): Promise<void> {
    this.input.hold();
    const stored = this.storeNow();
    this.ready = false;
    const releaseHomeViews = this.homeViews.suspend();
    try {
      await stored;
      const standing = new Set(this.editor.openDocs().map((doc) => doc.key));
      this.places = this.layoutsNow();
      await this.giveBack(reads, standing);
      this.tell([]);
    } finally {
      releaseHomeViews();
      this.ready = true;
      if (!this.leaving) {
        this.input.release();
      }
    }
    this.layoutSave.schedule();
    this.backupSave.schedule();
  }

  /** The stored list. One that is not whole is kept as a copy first, and no text it names counts as given back. */
  private async readStored(): Promise<StoredSession | null> {
    const key = this.key();
    const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(key);
    const vault = { id: this.vault.activeVaultId(), path: this.vault.activeVaultPath() };
    const stored = readStoredSession(raw, vault, isBrokenList(raw) ? await this.unnamedTexts(key) : []);
    if (raw !== null && stored?.whole === false) {
      this.log.record('error', '[startup] the stored list of open tabs is damaged or of another version; a copy of it is kept');
      keepUnreadList(key, raw);
      this.released.drop(backupsNamedIn(raw));
    }
    return stored === null ? null : { ...stored, tabs: this.ownTabs(key, stored.tabs) };
  }

  /**
   * A text has one list. One that both the list of plain vaults and that of a workspace name is the workspace's, which
   * took it along; so it leaves the plain one.
   */
  private ownTabs(key: string, tabs: readonly SessionTab[]): SessionTab[] {
    if (key !== SESSION_KEY) {
      giveUpIn(SESSION_KEY, tabs.map(copyOf).filter((id) => id !== undefined));
      return [...tabs];
    }
    const elsewhere = copiesNamedOutside(key);
    return tabs.flatMap((tab) => {
      if (!elsewhere.has(copyOf(tab) ?? '')) {
        return [tab];
      }
      return isTextTab(tab) && tab.onDisk ? [{ ...tab, backupId: undefined }] : [];
    });
  }

  /** Unsaved texts on disk that no other stored list names: a broken list may have. */
  private async unnamedTexts(key: string): Promise<string[]> {
    const ids = (await this.api?.listSessionBackups?.().catch(() => [])) ?? [];
    return unnamedBackups(ids, key);
  }

  /** A tab that could not come back; its unsaved text waits for the next start. */
  private failed(tab: SessionTab, error: unknown): typeof WAITS | null {
    this.log.record('error', `the tab "${tab.path}" could not be restored: ${String(error)}`);
    return copyOf(tab) === undefined ? null : WAITS;
  }

  /** A plugin's tab or a file outside the vaults that did not open while a folder is missing: what it shows may lie there. */
  private mayReturn(tab: SessionTab): boolean {
    const isVaultFile = tab.vaultId !== null || isTextTab(tab);
    return !isVaultFile && isFolderMissing(this.vault.vaults());
  }

  /**
   * D-332: a tab the owner (or the OS, or a test) opened while the session came back is no tab of the snapshot, so the
   * restored layout left it out. It comes back in front, in the order it was opened: the restore never takes the front
   * tab from what he opened since the reload.
   */
  private keepOpenedMeanwhile(restored: ReadonlySet<string>, placed: ReadonlySet<string>): void {
    for (const doc of this.editor.openDocs()) {
      if (!restored.has(doc.key) && !placed.has(doc.key)) {
        this.panes.open(doc.key);
      }
    }
  }

  /** Reopens one saved tab; answers the key of the doc it opened, null when the tab could not come back, or that it waits. */
  private async restoreTab(tab: SessionTab, pre: TabReads): Promise<Reopened> {
    const key = docKey(tab.vaultId, tab.path);
    if (tab.kind === 'image' || tab.kind === 'pdf') {
      // `keepFocused`: restore reopens the WHOLE saved tab set -- the clean-
      // focused-tab replacement (`openFile`'s default) would close every tab
      // but the last.
      await this.editor.openFile(tab.path, tab.vaultId ?? undefined, { keepFocused: true });
      return this.openKey(key);
    }
    if (isExternalTab(tab)) {
      return this.inItsMode(tab, await this.restoreExternal(tab, pre));
    }
    if (!isTextTab(tab)) {
      // A registered doc kind (ADR-0044): its owner recreates the tab from
      // the payload. Unregistered kinds (a plugin disabled since) close
      // silently. Snapshots written before the registry carried the
      // payload at the top level -- the browser tab's `url` -- so hand the
      // whole tab over; new snapshots carry it in `data`.
      const contrib = this.docKinds.get(tab.kind);
      if (contrib === undefined) {
        return null;
      }
      const data = 'data' in tab ? tab.data : tab;
      try {
        // A doc kind's key is its path (`pluginDoc`), the same vault-less key the snapshot wrote.
        contrib.restore(tab.path, data);
        return tab.path;
      } catch (error) {
        this.log.record('error', `doc kind "${tab.kind}" restore failed: ${String(error)}`);
        return null;
      }
    }

    return this.inItsMode(tab, await this.restoreText(tab, pre));
  }

  /** Shows the tab that came back the way it was shown before. */
  private inItsMode(tab: TextTab | ExternalTab, opened: Reopened): Reopened {
    if (typeof opened === 'string' && tab.viewMode !== undefined) {
      this.editor.restoreViewMode(tab.viewMode, opened);
    }
    if (typeof opened === 'string' && tab.name !== undefined) {
      this.editor.restoreName(tab.name, opened);
    }
    return opened;
  }

  /**
   * A file outside the vaults. Without unsaved text only a routed one comes back (D-328: main reads it in any run); one
   * with unsaved text always does, on its file or, when that cannot be read, on what was last read of it.
   */
  private async restoreExternal(tab: ExternalTab, { backup: kept, outside }: TabReads): Promise<Reopened> {
    const key = externalDocKey(tab.path);
    if (kept === null) {
      if (await this.backupIsThere(tab.backupId)) {
        return WAITS;
      }
      if (outside?.routed !== true) {
        return null;
      }
    } else if (this.holdsOther(key)) {
      return this.giveBackBeside(tab, kept.content);
    }
    if (outside !== null) {
      await this.editor.openExternalFile(tab.path, { prefetched: outside });
    }
    if (kept === null) {
      return this.openKey(key);
    }
    if (this.openKey(key) === null) {
      this.editor.openLostExternal(tab.path, kept.base);
      this.unreadable.push(nameOf(tab));
    }
    return this.takeKept(key, tab, kept);
  }

  /** A text tab: from its file, its backup, or both; the key it opened under. */
  private async restoreText(tab: TextTab, pre: TabReads): Promise<Reopened> {
    const key = docKey(tab.vaultId, tab.path);
    if (pre.backup === null && (await this.backupIsThere(tab.backupId))) {
      return WAITS;
    }
    const kept = pre.backup;
    if (kept !== null && this.holdsOther(key)) {
      return this.giveBackBeside(tab, kept.content);
    }
    if (pre.file !== null) {
      await this.editor.openFile(tab.path, tab.vaultId ?? undefined, { keepFocused: true, prefetched: pre.file });
    }
    if (kept === null) {
      if (pre.failure !== undefined && this.openKey(key) === null) {
        this.editor.error.set(ipcErrorMessage(pre.failure));
      }
      return tab.onDisk ? this.openKey(key) : null;
    }
    if (this.openKey(key) !== null) {
      return this.takeKept(key, tab, kept);
    }
    const text = kept.content.replace(/\r\n/g, '\n');
    // Nothing on disk to read: a vault-less tab is a scratch tab; one with a vault is a draft of a vault file (a daily
    // note from the template, a file that is gone or held) and keeps its vault key.
    if (tab.vaultId === null) {
      this.editor.openScratch(tab.path, text);
    } else {
      this.editor.restoreDraft(tab.vaultId, tab.path, text, tab.onDisk || tab.dirty !== false);
    }
    if (tab.onDisk) {
      this.unreadable.push(baseName(tab.path));
    }
    return this.givenBack(key, tab);
  }

  /** Whether the tab is open with a text of its own already. */
  private holdsOther(key: string): boolean {
    const open = this.editor.docFor(key);
    return open !== null && (this.backupIds.has(key) || isDirty(open));
  }

  /** Puts the unsaved text over the file its tab just read; a tab that takes none gets it beside. */
  private takeKept(key: string, tab: TextTab | ExternalTab, kept: SessionBackup): string | null {
    const doc = this.editor.docFor(key);
    const over = doc === null ? null : keptOver(doc, kept);
    if (over === null || this.editor.restoreBuffer(key, over.text, over.standing)) {
      return this.givenBack(key, tab);
    }
    return this.giveBackBeside(tab, kept.content);
  }

  /** A second text for a tab that already holds one (typed meanwhile, or from an earlier start) gets an untitled tab. */
  private giveBackBeside(tab: TextTab | ExternalTab, text: string): string | null {
    const name = nameOf(tab);
    let key = name;
    for (let n = 2; this.editor.docFor(key) !== null; n++) {
      key = name.replace(/(\.[^.]*)?$/, (extension) => `-${n}${extension}`);
    }
    this.editor.openScratch(key, text);
    return this.givenBack(key, tab);
  }

  private givenBack(key: string, tab: TextTab | ExternalTab): string | null {
    // A copy another workspace's list names too stays that one's: here the text gets a copy of its own.
    if (tab.backupId !== undefined && !copiesNamedOutside(this.key()).has(tab.backupId)) {
      this.backupIds.set(key, tab.backupId);
      this.written.add(tab.backupId);
    }
    return this.openKey(key);
  }

  /** Whether a backup that could not be read is still on disk; a list that fails counts as yes. */
  private async backupIsThere(id: string | undefined): Promise<boolean> {
    if (id === undefined || !this.api?.listSessionBackups) {
      return false;
    }
    return this.api.listSessionBackups().then((ids) => ids.includes(id), () => true);
  }

  /** `key` when a doc of that key is open, else null. */
  private openKey(key: string): string | null {
    return this.editor.openDocs().some((d) => d.key === key) ? key : null;
  }

  // --- persistence ---------------------------------------------------

  /** Every view's layout, the tabs that wait in their places: the active view's lives in the pane signals, the others in slots. */
  private layoutsNow(): Record<string, PaneLayoutSnapshot> {
    const now = { ...this.panes.snapshotOtherViews(), [this.panes.activeViewId()]: this.panes.snapshot() };
    return withWaiting(now, this.places, new Set([...this.parked].map(keyOf)));
  }

  private buildSnapshot(): SessionSnapshot {
    // Notes goes in `layout`, the rest in `views`.
    const { [DEFAULT_VIEW_ID]: notes, ...rest } = this.layoutsNow();
    const layout = notes ?? EMPTY_LAYOUT;
    const keys = this.panes.allTabKeys();
    const tabs: SessionTab[] = [];
    for (const key of keys) {
      const doc = this.editor.docFor(key);
      const named = doc !== null && doc.name !== fileNameOf(doc) ? { name: doc.name } : {};
      // An external (out-of-vault) tab without unsaved text is not restored:
      // main's read allowlist only lives for one run, and the OS association
      // reopens it on demand (ADR-0054) -- unless a plugin's route claims the
      // file, which main reads in any run (D-328). An in-app help tab (ADR-0070) is app content, not
      // user state -- the Help menu reopens it.
      if (doc?.external === true) {
        const backupId = this.backupIdOf(doc);
        if (doc.routed === true || backupId !== undefined) {
          const unsaved = backupId === undefined ? {} : { backupId };
          tabs.push({ vaultId: null, path: doc.path, kind: 'external', viewMode: doc.viewMode, ...unsaved, ...named });
        }
        continue;
      }
      if (!doc || doc.help !== undefined) {
        continue;
      }
      const pin = doc.pinned === true ? { pinned: true } : {};
      if (doc.kind === 'image') {
        tabs.push({ vaultId: doc.vaultId, path: doc.path, kind: 'image', ...pin });
      } else if (doc.kind === 'pdf') {
        tabs.push({ vaultId: doc.vaultId, path: doc.path, kind: 'pdf', ...pin });
      } else if (doc.kind !== 'text') {
        // A registered doc kind: its owner answers the payload. A kind that
        // lost its contribution (plugin disabled mid-session) is skipped --
        // nothing could restore it.
        const contrib = this.docKinds.get(doc.kind);
        if (contrib === undefined) {
          continue;
        }
        try {
          tabs.push({ vaultId: null, path: doc.path, kind: doc.kind, data: contrib.serialize(doc.path) });
        } catch (error) {
          this.log.record('error', `doc kind "${doc.kind}" serialize failed: ${String(error)}`);
        }
      } else {
        const draft = !doc.existsOnDisk && doc.vaultId !== null ? { dirty: doc.bufferContent !== doc.savedContent } : {};
        tabs.push({
          vaultId: doc.vaultId,
          path: doc.path,
          kind: 'text',
          onDisk: doc.existsOnDisk,
          viewMode: doc.viewMode,
          backupId: this.backupIdOf(doc),
          ...draft,
          ...pin,
          ...named,
        });
      }
    }
    return {
      version: 2,
      savedAt: Date.now(),
      layout,
      tabs: [...tabs, ...this.parked],
      ...(Object.keys(rest).length > 0 ? { views: rest } : {}),
    };
  }

  /** The name of the copy that holds the tab's text; none while the file holds it. */
  private backupIdOf(doc: OpenDoc): string | undefined {
    if (doc.kind !== 'text' || (doc.bufferContent === doc.savedContent && (doc.existsOnDisk || doc.external === true))) {
      this.backupIds.delete(doc.key);
      return undefined;
    }
    const id = this.backupIds.get(doc.key) ?? crypto.randomUUID();
    this.backupIds.set(doc.key, id);
    return id;
  }

  /** False when it could not be stored. */
  private saveLayoutNow(): boolean {
    this.layoutSave.cancel();
    if (!this.ready || this.leaving) {
      return true; // The stored session has not come back yet: it stays as it is.
    }
    try {
      localStorage.setItem(this.key(), JSON.stringify(this.buildSnapshot()));
      this.released.add(this.staleBackups());
      return true;
    } catch {
      // storage full / unavailable -- nothing we can do, don't crash typing
      return false;
    }
  }

  /**
   * Persists the layout + every dirty-buffer backup RIGHT NOW and waits for
   * the backup writes (bug-5): the exit flow awaits this before answering
   * "save" / "exit without saving", so the debounce window can't be lost to
   * the closing window. The layout goes first: it names the backup of a tab
   * that has none yet. False when unsaved text would not come back.
   */
  async flushNow(): Promise<boolean> {
    if (this.opening !== null) {
      await this.opening.catch(() => undefined);
    }
    return this.storeNow();
  }

  private async storeNow(): Promise<boolean> {
    if (!this.ready) {
      return !this.editor.openDocs().some(holdsUnsavedText);
    }
    const named = this.saveLayoutNow();
    return (await this.flushBackups()) && named;
  }

  /**
   * Stores this workspace's session for good, before the window starts over on another: from here on nothing can be
   * typed, or it would be in no copy. False when it could not be stored; the window then goes on as before.
   */
  private async leave(): Promise<boolean> {
    await this.opening?.catch(() => undefined);
    this.input.hold();
    if (!(await this.flushNow()) && this.editor.openDocs().some(holdsUnsavedText)) {
      this.editor.error.set(i18n.t('session.not_kept'));
      this.input.release();
      return false;
    }
    this.leaving = true;
    return true;
  }

  private leaveUnstored(): void {
    this.input.hold();
    this.leaving = true;
  }

  /** The copies of tabs that wait, but not those of the vault `besides`. */
  private waitingTexts(besides: string | null): string[] {
    return [...this.parked].filter((tab) => besides === null || tab.vaultId !== besides).map(copyOf).filter((id) => id !== undefined);
  }

  /** Closes the tabs whose text the owner gave up, those of the `waiting` copies too, and stores the session without them: their copies go. */
  private async dropUnsaved(waiting: readonly string[]): Promise<void> {
    await this.opening?.catch(() => undefined);
    for (const doc of this.editor.openDocs().filter(holdsUnsavedText)) {
      await this.editor.closeTab(doc.key, { silent: true });
    }
    this.parked = new Set([...this.parked].filter((tab) => !waiting.includes(copyOf(tab) ?? '')));
    waiting.forEach((id) => this.written.add(id));
    this.leaving = false;
    await this.flushNow();
    this.leaving = true;
  }

  /** True while the window waits to start over on another workspace: everything typed is stored already, or given up. */
  isStoredForGood(): boolean {
    return this.leaving;
  }

  private stay(): void {
    this.leaving = false;
    this.input.release();
    this.lookForFolders();
  }

  private async flushBackups(): Promise<boolean> {
    this.backupSave.cancel();
    if (!this.api || this.leaving) {
      return true;
    }
    const writes: Promise<unknown>[] = [];
    const live: string[] = [];
    for (const [path, id] of this.backupIds) {
      const doc = this.editor.docFor(path);
      if (!doc || doc.kind !== 'text') {
        continue;
      }
      live.push(id);
      writes.push(this.api.writeSessionBackup(id, doc.bufferContent, keptMeta(doc)));
      this.written.add(id);
    }
    // Drop backup files no tab needs any more (saved, or closed).
    this.released.drop(live);
    let deletion: Promise<void> | undefined;
    const stale = this.staleBackups();
    if (stale.length > 0) {
      this.released.add(stale);
      deletion = this.api.deleteSessionBackups(stale).then(() => this.released.drop(stale), () => undefined);
      for (const id of stale) {
        this.written.delete(id);
      }
    }
    // allSettled: a failed backup write must not abort its siblings.
    const results = await Promise.allSettled(writes);
    await deletion; // One that failed is finished by the next start, and loses nothing.
    return results.every((write) => write.status === 'fulfilled');
  }

  /** Backups this run holds that no tab needs any more, here or in another stored list: their text was saved or discarded. */
  private staleBackups(): string[] {
    const live = new Set([...this.backupIds].filter(([key]) => this.editor.docFor(key)?.kind === 'text').map(([, id]) => id));
    const stale = [...this.written].filter((id) => !live.has(id));
    const elsewhere = stale.length === 0 ? live : copiesNamedOutside(this.key());
    return stale.filter((id) => !elsewhere.has(id));
  }

  /** The texts a session that is not open keeps, given up by the owner. */
  private async dropUnsavedOf(key: string, ids: readonly string[]): Promise<void> {
    dropUnsavedIn(key, ids);
    this.released.add(ids);
    await this.pruneReleasedBackups();
  }

  /** On startup: finishes the deletions the last run did not. Any other backup may hold text nobody was given back. */
  private async pruneReleasedBackups(): Promise<void> {
    const kept = new Set([...this.backupIds.values(), ...[...this.parked].map(copyOf), ...copiesNamedOutside(this.key())]);
    const gone = this.released.ids().filter((id) => !kept.has(id));
    if (gone.length > 0) {
      await this.api?.deleteSessionBackups?.(gone).then(() => this.released.drop(gone), () => undefined);
    }
  }
}

/** A tab's file name; an external path is the system's own, with either slash. */
function nameOf(tab: TextTab | ExternalTab): string {
  return baseName(tab.path.replace(/\\/g, '/'));
}
