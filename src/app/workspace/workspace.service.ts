import { Injectable, computed, inject, signal } from '@angular/core';
import type {
  NewWorkspaceRequest,
  NewWorkspaceResult,
  DreyApi,
  WorkspaceAddRemoteResult,
  WorkspaceFolderInfo,
  WorkspacePatch,
  WorkspaceRemoteCheck,
  WorkspaceState,
  WorkspaceView,
} from '../../../shared/ipc-api';
import type { MessageKey } from '../../../shared/i18n';
import { ipcErrorMessage } from '../../../shared/ipc-error';
import { I18nService } from '../i18n';
import type { PiaChange } from '../../../packages/workspace/src/pia-access';
import { ToastService } from '../states';
import { ConfirmDialogService, type SaveDecision } from '../services/confirm-dialog.service';
import { EditorService } from '../services/editor.service';
import { holdsUnsavedText } from '../services/open-doc';
import { LeaveGuardService } from '../services/leave-guard.service';
import { UnsavedTabsService } from '../services/unsaved-tabs.service';
import { WriteWaits, type WaitQuestion } from '../services/write-waits.service';
import { VaultService } from '../vault';
import { carryNotesTabs, carryUnfiledTexts } from './notes-tabs';
import { workspaceLetters } from './workspace-initials';
import { SESSION_KEY, moveKept, renamedIds, startFromShared, takeShared, usedWorkspaceIds, vaultsOfOpenAlone } from './shared-layout';

/** What *Add workspace…* did (req-771). */
export type AddWorkspaceOutcome =
  | { readonly kind: 'cancelled' }
  | { readonly kind: 'added'; readonly id: string }
  | { readonly kind: 'listed'; readonly id: string }
  | { readonly kind: 'no_workspace'; readonly folder: string }
  | { readonly kind: 'failed'; readonly error: string };

/** The open tabs and their unsaved text, kept per workspace: stored before the window leaves one. */
export interface SessionKeeper {
  /** Stores them for good; false when unsaved text could not be kept, then the window stays. */
  leave(): Promise<boolean>;
  /** The same, but nothing is stored: the owner gave the unsaved text up. It is in its tabs until {@link dropUnsaved}. */
  leaveUnstored(): void;
  /** After either: the tabs with unsaved text close, and no copy of it stays behind, nor of the `waiting` ones. */
  dropUnsaved(waiting: readonly string[]): Promise<void>;
  /** The copies of tabs that cannot be opened now, but not those of the vault `besides`. */
  waitingTexts(besides: string | null): readonly string[];
  /** The window stays after all. */
  stay(): void;
  /** The unsaved texts of a session that is not open, stored under `key`. */
  unsavedIn(key: string): Promise<string[]>;
  dropUnsavedIn(key: string, ids: readonly string[]): Promise<void>;
}

/** A folder compared as the main process keys it: forward slashes, no trailing slash, case folded. */
function folderKey(folder: string): string {
  return folder.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
}

const REOPEN_SETTINGS_KEY = 'drey.settings.reopen';

const SLOW: WaitQuestion = { title: 'exit.slow.title', message: 'workspace.switch.slow', go: 'workspace.switch.slow_go' };

const EMPTY: WorkspaceState = { enabled: false, workspaces: [], activeId: null, newWorkspacesIn: '' };

/**
 * The renderer's view of the workspaces (ADR-0116, req-494): the list, the
 * active one, and the calls that change them. A switch saves or discards
 * unsaved tabs first (asked), then reloads the window, so every service starts
 * over on the new workspace's folders and its own session.
 */
@Injectable({ providedIn: 'root' })
export class WorkspaceService {
  private readonly i18n = inject(I18nService);
  private readonly dialogs = inject(ConfirmDialogService);
  private readonly editor = inject(EditorService);
  private readonly toasts = inject(ToastService);
  private readonly leaveGuards = inject(LeaveGuardService);
  private readonly unsavedTabs = inject(UnsavedTabsService);
  private readonly waits = inject(WriteWaits);
  private readonly vault = inject(VaultService);
  private readonly api = typeof window !== 'undefined' && typeof window.dreyApi?.getWorkspaces === 'function' ? window.dreyApi : null;

  readonly state = signal<WorkspaceState>(EMPTY);
  readonly enabled = computed(() => this.state().enabled);
  readonly workspaces = computed(() => this.state().workspaces);
  readonly active = computed<WorkspaceView | null>(() => this.state().workspaces.find((w) => w.active) ?? null);
  /** The workspace of the notes folder that stands beside every project (ADR-0149); null when none is chosen. */
  readonly notes = computed<WorkspaceView | null>(() => this.state().notes ?? null);
  /** The letters on each workspace's tile, by id. */
  readonly letters = computed(() => workspaceLetters(this.state().workspaces));
  /** Open the New workspace… dialog. */
  readonly creating = signal(false);
  /** Drey has no folder to keep a note in: nothing is registered, and that is known, not a list that could not be read. */
  readonly missing = computed(() => this.vault.registryLoaded() && this.vault.vaults().length === 0 && this.state().listUnread !== true);
  /** Open Settings on the workspaces; the shell does it and takes the wish back. */
  readonly managing = signal(false);
  /** A folder the New workspace… dialog takes as its existing folder when it opens (req-771). */
  readonly creatingFolder = signal<string | null>(null);
  private session: SessionKeeper | null = null;
  private reopening: Promise<void> | null = null;
  /**
   * The workspace this window keeps its tabs and its layout for: the one the first read named, for the whole life of
   * the window; null for plain vaults, and when that read failed. `state` can name another before the reload.
   */
  private shown: string | null | undefined;
  /** The first read; the plugins, the docks and the session wait for it to know whose layout and tabs to read. */
  readonly ready: Promise<void> = this.refresh().catch(() => undefined).then(() => void (this.shown = this.state().activeId));

  constructor() {
    if (typeof window !== 'undefined' && typeof window.dreyApi?.onVaultChanged === 'function') {
      window.dreyApi.onVaultChanged((push) => {
        if (push.vaultId === undefined) {
          void this.refresh();
        }
      });
    }
    // A clone's progress and end arrive on their own (req-508b).
    if (typeof window !== 'undefined' && typeof window.dreyApi?.onWorkspaceChanged === 'function') {
      window.dreyApi.onWorkspaceChanged((state) => this.take(state));
    }
    if (typeof window !== 'undefined' && typeof window.dreyApi?.onOpenWorkspace === 'function') {
      window.dreyApi.onOpenWorkspace((id) => void this.switchTo(id));
    }
  }

  async refresh(): Promise<void> {
    if (this.api !== null) {
      this.take(await this.api.getWorkspaces());
    }
  }

  /**
   * The state as main tells it. The first one after the list of workspaces could not be read brings other folders:
   * the window starts over on them, once its open tabs are kept, and stays as it is when they cannot be.
   */
  private take(next: WorkspaceState): void {
    if (this.state().listUnread !== true || !next.enabled) {
      this.show(next);
      return;
    }
    this.reopen(() => carryUnfiledTexts(this.shown ?? null, next.activeId));
  }

  /** `kept`: once the open tabs are stored. */
  private reopen(kept: () => void = () => undefined): void {
    this.reopening ??= this.settleUnsaved().then((stored) => {
      if (stored) {
        kept();
        this.startOver();
      }
    });
  }

  /**
   * A workspace can get another id while it is listed: a clone brings the shared definition with its own. What is kept
   * of it goes along. When something is kept under that id already (it was on this device before), the window that
   * shows it starts over on that.
   */
  private show(next: WorkspaceState): void {
    const renamed = renamedIds(this.workspaces(), next.workspaces);
    this.state.set(next);
    for (const [from, to] of renamed) {
      if (moveKept(from, to)) {
        this.shown = this.shown === from ? to : this.shown;
      } else if (this.shown === from) {
        this.reopen();
      }
    }
  }

  private startOver(): void {
    window.location.reload();
  }

  /** The session registers itself: it needs this service to know whose tabs it holds. */
  keepSession(keeper: SessionKeeper): void {
    this.session = keeper;
  }

  /** The `localStorage` key of what is kept per workspace: `<base>:<id>`, and `base` itself for plain vaults. */
  storageKey(base: string): string {
    const id = this.shown === undefined ? this.state().activeId : this.shown;
    return id === null ? base : `${base}:${id}`;
  }

  /**
   * The same for a layout of the window, to be asked at each read and write. A workspace that has none yet starts from
   * the one stored under `base`; `adapt` gets that one and answers what this workspace takes of it. Call it once, after
   * `ready`.
   */
  layoutKey(base: string, adapt: (raw: string) => string = (raw) => raw): () => string {
    startFromShared(this.storageKey(base), base, adapt);
    return () => this.storageKey(base);
  }

  /** The vaults that only the open workspace holds. */
  ownVaults(): ReadonlySet<string> {
    return vaultsOfOpenAlone(this.workspaces());
  }

  /** `force` reloads even when `id` is already active (a device's first workspace is active at once). */
  async switchTo(id: string, force = false): Promise<void> {
    if (this.api === null || (id === this.state().activeId && !force) || !(await this.settleUnsaved())) {
      return;
    }
    // The device's first workspace takes the open tabs along: with a workspace open, nothing shows the plain ones.
    const isFirst = this.shown === null && id === this.state().activeId;
    await this.leaving(this.api.switchWorkspace(id));
    if (isFirst) {
      takeShared(`${SESSION_KEY}:${id}`);
    } else {
      this.carryNotes(id);
    }
    this.startOver();
  }

  /** The notes folder stays beside the next project, and so do its open tabs. */
  private carryNotes(to: string | null): void {
    const vault = this.notesVault();
    if (vault !== null && this.shown !== undefined) {
      carryNotesTabs(this.shown, to, vault);
    }
  }

  private notesVault(): string | null {
    return this.notes()?.sources.find((source) => source.kind === 'main')?.vaultId ?? null;
  }

  async create(request: NewWorkspaceRequest): Promise<NewWorkspaceResult> {
    if (this.api === null) {
      return { ok: false, error: this.i18n.t('workspace.unavailable') };
    }
    const result = await this.api.createWorkspace({ ...request, usedIds: usedWorkspaceIds() });
    await this.refresh();
    return result;
  }

  async openFolder(mainFolder: string): Promise<NewWorkspaceResult> {
    if (this.api === null) {
      return { ok: false, error: this.i18n.t('workspace.unavailable') };
    }
    const result = await this.api.openWorkspaceFolder(mainFolder);
    await this.refresh();
    return result;
  }

  /**
   * *Add workspace…* (req-771): the folder picker, then a folder that holds a workspace joins the
   * list. One already listed (by its main folder or a folder of it) is only reported; a folder
   * without a workspace is reported so the page can offer *New workspace…* with it. The open
   * workspace stays open — unless the device had none, then the added one is it.
   */
  async addWorkspace(): Promise<AddWorkspaceOutcome> {
    const folder = await this.pickFolder(this.i18n.t('workspace.add.title'));
    if (folder === null) {
      return { kind: 'cancelled' };
    }
    const info = await this.inspectFolder(folder);
    if (info.workspace === undefined) {
      return { kind: 'no_workspace', folder };
    }
    const listed = this.listedAt(folder);
    if (listed !== null) {
      return { kind: 'listed', id: listed.id };
    }
    const hadActive = this.state().activeId !== null;
    const result = await this.openFolder(folder);
    if (!result.ok) {
      return { kind: 'failed', error: result.error };
    }
    if (!hadActive) {
      await this.switchTo(result.id, true);
    }
    return { kind: 'added', id: result.id };
  }

  /** The listed workspace whose main folder or source folder is `folder`. */
  private listedAt(folder: string): WorkspaceView | null {
    const key = folderKey(folder);
    return this.state().workspaces.find((w) => folderKey(w.mainFolder) === key || w.sources.some((s) => folderKey(s.path) === key)) ?? null;
  }

  async update(id: string, patch: WorkspacePatch): Promise<void> {
    await this.writing(async (api) => this.show(await api.updateWorkspace(id, patch)));
  }

  async addSource(id: string, folder?: string, readOnly?: boolean): Promise<void> {
    await this.writing(async (api) => this.show(await api.addWorkspaceSource(id, folder, readOnly)));
  }

  async setReadOnly(id: string, name: string, readOnly: boolean): Promise<void> {
    await this.writing(async (api) => this.show(await api.setWorkspaceSourceReadOnly(id, name, readOnly)));
  }

  async removeSource(id: string, name: string): Promise<void> {
    await this.writing(async (api) => this.show(await api.removeWorkspaceSource(id, name)));
  }

  /** A call that writes a definition file. When main refuses it, a line says so and the state is read again. */
  private async writing(call: (api: DreyApi) => Promise<unknown>): Promise<void> {
    if (this.api === null) {
      return;
    }
    try {
      await call(this.api);
    } catch {
      this.toasts.show({ text: this.i18n.t('workspace.not_saved'), kind: 'error' });
      await this.refresh();
    }
  }

  /** `vaultId`: the folder that is not where it was. */
  async locate(id: string, vaultId: string): Promise<void> {
    await this.writing(async (api) => this.show(await api.locateWorkspaceSource(id, vaultId)));
  }

  async forget(id: string): Promise<void> {
    if (this.api === null) {
      return;
    }
    const view = this.state().workspaces.find((w) => w.id === id);
    const ok = await this.dialogs.confirm({
      title: this.i18n.t('workspace.forget.title'),
      message: this.i18n.t('workspace.forget.message', { name: view?.name ?? id }),
      confirmLabel: this.i18n.t('workspace.forget.confirm'),
    });
    if (!ok) {
      return;
    }
    await (view?.active === true ? this.forgetOpen(view) : this.forgetClosed(id, view?.name ?? id));
  }

  private async forgetOpen({ id, name }: WorkspaceView): Promise<void> {
    if (this.api === null) {
      return;
    }
    const decision = await this.askUnsaved('workspace.forget.unsaved_title', 'workspace.forget.unsaved');
    // Those of the notes folder go along to the next project.
    const waiting = this.session?.waitingTexts(this.notesVault()) ?? [];
    if (decision === 'cancel' || !(await this.givesUp(waiting.length, name))) {
      return;
    }
    // The workspace leaves the list: a text kept for it would be found nowhere.
    const drops = decision === 'discard';
    if (drops) {
      this.session?.leaveUnstored();
    } else if (!(await this.keepTabs())) {
      return;
    }
    const state = await this.leaving(this.api.forgetWorkspace(id));
    await (drops || waiting.length > 0 ? this.session?.dropUnsaved(waiting) : undefined);
    this.carryNotes(state.activeId);
    this.show(state);
    // The window starts over on the workspace that took its place, or on none; Settings comes back open (D-175).
    sessionStorage.setItem(REOPEN_SETTINGS_KEY, 'vault');
    this.startOver();
  }

  /** Text of files whose folder is missing cannot be saved now: the workspace goes without it, or it stays. */
  private givesUp(count: number, name: string): Promise<boolean> {
    return count === 0 ? Promise.resolve(true) : this.dialogs.confirm({
      title: this.i18n.t('workspace.forget.unsaved_title'),
      message: this.i18n.t('workspace.forget.unsaved_waiting', { name, count }),
      confirmLabel: this.i18n.t('workspace.forget.without_them'),
    });
  }

  /** One that is not open may keep unsaved text too. It can be saved only in its tabs: saving opens the workspace, and it stays. */
  private async forgetClosed(id: string, name: string): Promise<void> {
    const key = `${SESSION_KEY}:${id}`;
    const texts = (await this.session?.unsavedIn(key)) ?? [];
    const decision = texts.length === 0 ? 'discard' : await this.dialogs.decide({
      title: this.i18n.t('workspace.forget.unsaved_title'),
      message: this.i18n.t('workspace.forget.unsaved_closed', { name, count: texts.length }),
      saveLabel: this.i18n.t('workspace.forget.open_first'),
    });
    if (decision === 'save') {
      await this.switchTo(id);
    } else if (decision === 'discard') {
      this.show(await this.api!.forgetWorkspace(id));
      await this.session?.dropUnsavedIn(key, texts);
    }
  }

  /** For an action that needs a workspace: true when there is none, and the New workspace… dialog opens in its place. */
  askWhenMissing(): boolean {
    if (this.missing()) {
      this.creating.set(true);
    }
    return this.missing();
  }

  /** The folder picker, then the New workspace… dialog on the folder that was chosen. */
  async createInExisting(): Promise<void> {
    const folder = await this.pickFolder(this.i18n.t('workspace.location.existing_title'));
    if (folder !== null) {
      this.creatingFolder.set(folder);
      this.creating.set(true);
    }
  }

  pickFolder(title: string): Promise<string | null> {
    return this.api === null ? Promise.resolve(null) : this.api.pickWorkspaceFolder(title);
  }

  /** What a Location is: exists, empty, a repository, holds a workspace (req-535). */
  inspectFolder(folder: string): Promise<WorkspaceFolderInfo> {
    return this.api === null ? Promise.resolve({ exists: false, empty: true, repository: false }) : this.api.inspectWorkspaceFolder(folder);
  }

  async openDefinition(id: string): Promise<void> {
    await this.api?.openWorkspaceDefinition(id);
  }

  async setDefinitionIn(id: string, where: string): Promise<void> {
    await this.writing(async (api) => this.show(await api.setWorkspaceDefinitionIn(id, where)));
  }

  /** `git ls-remote` before Create: ok, or git's own last line. */
  async checkRemote(url: string): Promise<WorkspaceRemoteCheck> {
    return this.api === null ? { ok: false, detail: this.i18n.t('workspace.unavailable') } : this.api.checkWorkspaceRemote(url);
  }

  cancelCheck(): void {
    void this.api?.cancelWorkspaceRemoteCheck();
  }

  async addClone(id: string, url: string): Promise<void> {
    await this.writing(async (api) => this.show(await api.addWorkspaceClone(id, url)));
  }

  /** *Add remote…* (req-644b): null when added, else git's reason for the row's outcome line. */
  async addRemote(id: string, name: string, url: string): Promise<string | null> {
    return this.applied(this.api?.addWorkspaceRemote(id, name, url));
  }

  /** The Branch field's choices (req-645): a folder's branches (its current one first) or a URL's; empty when unknown. */
  async branches(folderOrUrl: string): Promise<readonly string[]> {
    return this.api === null ? [] : this.api.listWorkspaceBranches(folderOrUrl);
  }

  /** The Branch field (req-645): null when written, else git's reason. */
  async setBranch(id: string, name: string, branch: string): Promise<string | null> {
    return this.applied(this.api?.setWorkspaceBranch(id, name, branch));
  }

  /** *Make first commit* (req-645): null when made, else git's reason. */
  async firstCommit(id: string, name: string): Promise<string | null> {
    return this.applied(this.api?.makeWorkspaceFirstCommit(id, name));
  }

  private async applied(call: Promise<WorkspaceAddRemoteResult> | undefined): Promise<string | null> {
    if (call === undefined) {
      return this.i18n.t('workspace.unavailable');
    }
    let refusal: string | null = null;
    await this.writing(async () => {
      const result = await call;
      if (result.ok) {
        this.show(result.state);
      } else {
        refusal = result.detail;
      }
    });
    return refusal;
  }

  async clone(id: string, name: string): Promise<void> {
    if (this.api !== null) {
      this.show(await this.api.cloneWorkspaceSource(id, name));
    }
  }

  async cloneMissing(id: string): Promise<void> {
    if (this.api !== null) {
      this.show(await this.api.cloneMissingWorkspaceSources(id));
    }
  }

  /** The Settings page to open once the session is back after the open workspace was removed (D-175); read once. */
  takeReopenSettings(): string | null {
    const page = sessionStorage.getItem(REOPEN_SETTINGS_KEY);
    sessionStorage.removeItem(REOPEN_SETTINGS_KEY);
    return page;
  }

  cancelClone(id: string, name: string): void {
    void this.api?.cancelWorkspaceClone(id, name);
  }

  async setNewWorkspacesIn(folder: string): Promise<void> {
    if (this.api !== null) {
      this.show(await this.api.setNewWorkspacesIn(folder));
    }
  }

  /** The notes folder beside every project; null = none. Main's reason when the folder cannot be it, else null. */
  async setNotesFolder(folder: string | null): Promise<string | null> {
    if (this.api === null) {
      return this.i18n.t('workspace.unavailable');
    }
    try {
      this.show(await this.api.setNotesFolder(folder));
      return null;
    } catch (error) {
      return ipcErrorMessage(error);
    }
  }

  /** *Choose…* of the notes folder: the picker, then the folder, or a dialog with the reason it cannot be it. */
  async chooseNotesFolder(): Promise<void> {
    const title = this.i18n.t('workspace.notes.title');
    const folder = await this.pickFolder(title);
    const refusal = folder === null ? null : await this.setNotesFolder(folder);
    if (refusal !== null) {
      await this.dialogs.message({ title, message: refusal });
    }
  }

  /** Unsaved tabs before a switch: save, discard, or stay. True when the switch may go on. */
  private async settleUnsaved(): Promise<boolean> {
    return (await this.askUnsaved('workspace.switch.unsaved_title', 'workspace.switch.unsaved')) !== 'cancel' && (await this.keepTabs());
  }

  /** What becomes of the unsaved text: 'save' when none is left, 'discard' when the owner said so, 'cancel' when the window stays. */
  private async askUnsaved(title: MessageKey, message: MessageKey): Promise<SaveDecision> {
    if (!(await this.leaveGuards.mayLeave())) {
      return 'cancel';
    }
    const [waited, count] = await Promise.all([this.unsavedTabs.settled(SLOW), this.unsavedTabs.flush()]);
    if (waited === 'stay') {
      return 'cancel';
    }
    if (count > 0) {
      this.toasts.show({ text: this.i18n.t('workspace.switch.tabs_unwritten', { count }), kind: 'error' });
      return 'cancel';
    }
    if (!this.unsaved()) {
      return 'save';
    }
    const decision = await this.dialogs.decide({ title: this.i18n.t(title), message: this.i18n.t(message) });
    if (decision === 'save') {
      const saved = await this.waits.orAsk(this.editor.saveAll(), SLOW);
      if (saved === 'leave') {
        return 'discard';
      }
      if (saved === 'stay' || this.unsaved()) {
        return 'cancel'; // A save failed (the editor says so), or its question was cancelled.
      }
    }
    return decision;
  }

  private unsaved(): boolean {
    return this.editor.openDocs().some(holdsUnsavedText);
  }

  private keepTabs(): Promise<boolean> {
    return this.session?.leave() ?? Promise.resolve(true);
  }

  /** The call that changes the open workspace; when it fails the window stays, and so does its session. */
  private async leaving<T>(call: Promise<T>): Promise<T> {
    try {
      return await call;
    } catch (error) {
      this.session?.stay();
      throw error;
    }
  }
}
