// i18n: catalog
import { changeInTab } from '../../../shared/change-in-tab.js';
import { frontVaultIds } from '../../../shared/front-vaults';
import { isListedNote } from '../../../shared/note-listing.js';
import type { DreyPluginApi, FindQuery } from '../../../shared/plugin-api/renderer';
import { foldText } from '../../../shared/section-search/fold.js';
import { inTemplateFolder } from '../../../shared/template-folders.js';
import type { TaskChange } from '../shared/task-line.js';
import { hasTag, hasWords, sortTasks } from '../shared/task-query.js';
import { changeTaskIn, scanTasks, type TaskRecord } from '../shared/tasks.js';
import { readPrefs, writePrefs, type TaskPrefs } from './prefs.js';

interface IndexState {
  readonly building: boolean;
  /** What the index could not read, by vault. */
  readonly unread: Readonly<Record<string, readonly string[]>>;
}

const noteKey = ({ vaultId, path }: { readonly vaultId: string | null; readonly path: string }): string =>
  `${vaultId} ${path}`;

/**
 * The tasks of all notes as the window knows them, the owner's choices of what to list, and the way a change of a task
 * takes.
 */
export class TaskList {
  prefs = readPrefs();
  /** The tasks as the files hold them, of every vault. */
  onDisk: readonly TaskRecord[] = [];
  /** `onDisk` holds all of them; false before the first pull and during the index's first round. */
  complete = false;
  private index: IndexState = { building: false, unread: {} };
  private vaults: Awaited<ReturnType<DreyPluginApi['vault']['listVaults']>> = [];
  private templateDirs: readonly string[] = [];
  /** The open notes git ignores: their tabs count as little as their files. */
  private ignored: ReadonlySet<string> = new Set();
  private judged = 0;
  private resting: number | undefined;
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly api: DreyPluginApi,
    /** After each pull of the index. */
    private readonly pulled: () => void,
  ) {
    api.documents.onChange((event) => {
      if (event.type === 'active-changed' || event.type === 'docs-changed') {
        this.changed();
        if (event.type === 'docs-changed') {
          void this.judgeTabs();
        }
      } else if (event.type === 'buffer-changed') {
        const active = api.documents.active();
        if (active?.kind === 'text' && noteKey(active) === noteKey(event)) {
          // Once the typing rests: a workspace holds many tasks.
          window.clearTimeout(this.resting);
          this.resting = window.setTimeout(this.changed, 200);
        }
      } else if (event.type === 'dirty-changed' && !event.dirty) {
        void this.pull();
      }
    });
    api.vault.onChanged(() => void this.pull());
    api.backend.on('index-updated', () => void this.pull());
    void this.pull();
  }

  /** Calls `listener` when the tasks or the choices change. */
  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  readonly changed = (): void => {
    writePrefs(this.prefs);
    [...this.listeners].forEach((listener) => listener());
  };

  stop(): void {
    window.clearTimeout(this.resting);
  }

  choose(choice: Partial<TaskPrefs>): void {
    this.prefs = { ...this.prefs, ...choice };
    this.changed();
  }

  get activeVaultId(): string | null {
    return this.vaults.find(({ active }) => active)?.id ?? null;
  }

  /** The ids of every vault whose tasks are listed. */
  get vaultIds(): string[] {
    return this.vaults.map(({ id }) => id);
  }

  /** Whether the folder's scope covers the notes folder too. */
  get withNotes(): boolean {
    return frontVaultIds(this.vaults).length > 1;
  }

  vaultName(vaultId: string): string {
    return this.vaults.find(({ id }) => id === vaultId)?.name ?? vaultId;
  }

  /** Whether every note of every vault was read. */
  get isWhole(): boolean {
    return this.complete && Object.keys(this.index.unread).length === 0;
  }

  /** What keeps the list of a scope from being whole. A note's own tasks are read from its tab, so there is nothing. */
  gaps(scope: FindQuery['scope']): IndexState {
    const unread = Object.entries(this.index.unread).filter(([vaultId]) => this.covers(scope, vaultId));
    return scope === 'file' ? { building: false, unread: {} } : { ...this.index, unread: Object.fromEntries(unread) };
  }

  /** The tasks the panel's filter and the owner's choices select, in the chosen order. */
  select({ scope, tags, text }: FindQuery): TaskRecord[] {
    const { kinds, hideDone, sort } = this.prefs;
    // Without accents and case, as Search compares.
    const matchesText = hasWords(text, foldText);
    const found = this.inScope(scope).filter(
      (task) =>
        kinds.includes(task.kind) &&
        !(hideDone && task.done) &&
        tags.every((tag) => hasTag(task, tag)) &&
        matchesText(task),
    );
    return sortTasks(found, sort);
  }

  private covers(scope: FindQuery['scope'], vaultId: string): boolean {
    return scope === 'all' || frontVaultIds(this.vaults).includes(vaultId);
  }

  /** A tab with unsaved text stands for its file, unless the index would leave that file out. */
  private inScope(scope: FindQuery['scope']): TaskRecord[] {
    const { documents } = this.api;
    if (scope === 'file') {
      const active = documents.active();
      return active?.kind === 'text' ? scanTasks(active.path, active.buffer, active.vaultId ?? '') : [];
    }
    const unsaved = documents
      .list()
      .filter(
        (tab) =>
          tab.kind === 'text' &&
          tab.dirty &&
          tab.vaultId !== null &&
          this.covers(scope, tab.vaultId) &&
          isListedNote(tab.path) &&
          !inTemplateFolder(tab.path, this.templateDirs) &&
          !this.ignored.has(noteKey(tab)),
      );
    const replaced = new Set(unsaved.map(noteKey));
    const saved = this.onDisk.filter((task) => this.covers(scope, task.vaultId) && !replaced.has(noteKey(task)));
    return [...saved, ...unsaved.flatMap(({ path, buffer, vaultId }) => scanTasks(path, buffer, vaultId!))];
  }

  private async pull(): Promise<void> {
    const { backend, vault, appConfig } = this.api;
    try {
      // Asked first: a round that ends in between pushes `index-updated`.
      const index = (await backend.invoke('index-state')) as Partial<IndexState> | null | undefined;
      this.index = { building: index?.building === true, unread: index?.unread ?? {} };
      const [tasks, vaults, { templates }] = await Promise.all([
        backend.invoke('list') as Promise<TaskRecord[] | null>,
        vault.listVaults(),
        appConfig.get(),
      ]);
      this.onDisk = tasks ?? [];
      this.vaults = vaults;
      this.templateDirs = [templates.dir, templates.promptsDir];
      this.complete = !this.index.building;
    } catch {
      this.onDisk = [];
      this.complete = false;
    }
    this.changed();
    void this.judgeTabs();
    this.pulled();
  }

  private async judgeTabs(): Promise<void> {
    const mine = ++this.judged;
    const notes = this.api.documents
      .list()
      .flatMap(({ kind, vaultId, path }) => (kind === 'text' && vaultId !== null ? [{ vaultId, path }] : []));
    try {
      const ignored =
        notes.length === 0 ? [] : ((await this.api.backend.invoke('ignored-notes', { notes })) as typeof notes);
      if (mine === this.judged) {
        this.ignored = new Set(ignored.map(noteKey));
        this.changed();
      }
    } catch {
      // What was known of the ignored notes stays.
    }
  }

  /** Changes a task, and says so where that did not come to its file. */
  async change(task: TaskRecord, change: TaskChange): Promise<void> {
    const outcome = await this.write(task, change);
    if (outcome !== 'saved') {
      this.api.ui.toast({
        kind: 'error',
        text: this.api.i18n.t(outcome === 'unsaved' ? 'tasks.change.unsaved' : 'tasks.change.refused', {
          note: task.path,
        }),
      });
      void this.pull();
    }
  }

  /** In the open tab of the task's own note, so what is unsaved there stays; else the main half does it in the file. */
  private async write(task: TaskRecord, change: TaskChange): Promise<'saved' | 'unsaved' | 'undone'> {
    const { documents, backend } = this.api;
    const vaultId = task.vaultId === '' ? null : task.vaultId;
    const open = documents.get(task.path, { vaultId });
    if (open?.kind !== 'text') {
      const changed =
        vaultId !== null && ((await backend.invoke('change', { task, change }).catch(() => false)) as boolean);
      return changed ? 'saved' : 'undone';
    }
    const next = changeTaskIn(open.buffer, task, change);
    if (next === null) {
      return 'undone';
    }
    return next.content === open.buffer
      ? 'saved'
      : changeInTab(documents, { path: task.path, vaultId }, open.buffer, next.content);
  }
}
