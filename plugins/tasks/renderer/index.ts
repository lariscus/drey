import type {
  DreyPluginApi,
  FindQuery,
  PluginRendererModule,
} from '../../../shared/plugin-api/renderer';
import type { TaskRecord } from '../shared/tasks.js';
import type { TaskChange } from '../shared/task-change.js';
import { scanTasks } from '../shared/tasks.js';
import { changeTask } from './change-task.js';
import { filterVisibleTasks, readPrefs, writePrefs, type TaskScope } from './filter.js';
import { TasksPanel } from './tasks-panel.js';
import { ignoredTabs, withOpenBufferHits, type LeftOut } from './open-buffer-tasks.js';
import { taskToggleExtension, toggleInFocusedSurface } from './task-toggle.js';
import { taskMetaExtension, useDatePicker, useOverlays } from './task-meta.js';
import { taskBadgeExtension } from './task-badge.js';
import { startReminders } from './reminders.js';
import { onDayChange } from '../../../shared/day-change.js';
import { dayRedrawExtension } from './day-redraw.js';
import { useTaskText } from './task-text.js';
import { taskCompletionExtension } from './task-completion.js';
import { createTasksSettingsPage, REMINDERS_ENABLED_KEY } from './settings.js';
import { frontVaultIds, type FrontVault } from '../../../shared/front-vaults';
import { taskScopeVaults } from './task-scope.js';

const panelScope = (scope: TaskScope): FindQuery['scope'] => (scope === 'document' ? 'file' : scope);

/** The due-date digest controller (req-65) — stopped in `deactivate`. */
let reminders: ReturnType<typeof startReminders> | null = null;
let stopDayWatch: () => void = () => undefined;
let resting: number | undefined;

/**
 * The Tasks plugin's renderer: the tasks of the open note, the folder or the
 * whole workspace, the panel that lists them with a filter of its own, and the
 * `Mod+Enter` checkbox toggle as editor extensions. Plus the daily due-date
 * reminder digest (req-65) and the plugin's Settings page.
 */
const plugin: PluginRendererModule = {
  activate(api: DreyPluginApi) {
    // -- state ---------------------------------------------------------------
    const prefs = readPrefs();
    const state = {
      scope: prefs.scope,
      hideDone: prefs.hideDone,
      kinds: [...prefs.kinds],
      sort: prefs.sort,
      /** The index list from the plugin main (every vault, vaultId-stamped). */
      vaultTasks: [] as TaskRecord[],
      activePath: null as string | null,
      /** The active document's vault (document-scope records are stamped with it). */
      activeVault: null as string | null,
      activeBuffer: '',
      /** The index's first round is not through: the list is not all there. */
      indexBuilding: false,
      /** What the index could not read, by vault. */
      unread: {} as Record<string, readonly string[]>,
      /** `vaultTasks` holds every vault's tasks; false before the first pull and during the first round. */
      tasksComplete: false,
    };
    const listeners = new Set<() => void>();
    /** The vault registry (ADR-0051) for the Vault scope + the group badges. */
    let vaultNames = new Map<string, string>();
    let activeVaultId: string | null = null;
    let knownVaults: readonly FrontVault[] = [];
    let leftOut: LeftOut = { templateDirs: [], ignored: new Set() };
    const persist = (): void => {
      // The words of the filter are for this session: a list that starts filtered would hide tasks.
      writePrefs({
        scope: state.scope,
        hideDone: state.hideDone,
        kinds: state.kinds,
        queryTags: [],
        queryText: '',
        sort: state.sort,
      });
    };
    const notify = (): void => {
      persist();
      for (const listener of [...listeners]) {
        listener();
      }
    };

    /** While a note is typed in: once the typing rests, for a workspace holds many tasks. */
    const notifySoon = (): void => {
      window.clearTimeout(resting);
      resting = window.setTimeout(notify, 200);
    };

    // -- due-date reminders (req-65) -----------------------------------------
    // One digest per local day over the DISK index (`state.vaultTasks` — a
    // task in an unsaved buffer counts after its save, never before), set
    // in `reminders.ts`. The day gate and the switch live in the plugin
    // config, not the panel's localStorage view prefs.
    reminders = startReminders({
      getTasks: () => state.vaultTasks,
      isComplete: () => state.tasksComplete,
      now: () => new Date(),
      isEnabled: () =>
        api.settings.get<boolean>(REMINDERS_ENABLED_KEY).then((value) => value !== false),
      lastDay: () => api.settings.get<string>('remindersLastDay'),
      setLastDay: (day) => api.settings.set('remindersLastDay', day),
      notify: (request) => void api.ui.notify(request),
      onClick: () => panel.open(),
      t: api.i18n.t,
    });
    api.ui.registerSettingsPage(createTasksSettingsPage(api));

    // -- document scope: the focused pane's live buffer ----------------------
    const pullActive = (): void => {
      const active = api.documents.active();
      const isText = active !== null && active.kind === 'text';
      state.activePath = isText ? active.path : null;
      state.activeVault = isText ? active.vaultId : null;
      state.activeBuffer = isText ? active.buffer : '';
    };
    pullActive();
    api.documents.onChange((event) => {
      if (event.type === 'active-changed' || event.type === 'docs-changed') {
        pullActive();
        notify();
        if (event.type === 'docs-changed') {
          void judgeTabs();
        }
        return;
      }
      if (event.type === 'buffer-changed' && event.path === state.activePath && event.vaultId === state.activeVault) {
        state.activeBuffer = event.content;
        notifySoon();
        return;
      }
      if (event.type === 'dirty-changed' && !event.dirty) {
        // A save just landed -- the vault list would otherwise go stale.
        void refreshVault();
      }
    });

    /** A tab was opened, or the index read the ignore files again. */
    let judged = 0;
    const judgeTabs = async (): Promise<void> => {
      const mine = ++judged;
      const ignored = await ignoredTabs(api).catch(() => null);
      if (ignored !== null && mine === judged) {
        leftOut = { ...leftOut, ignored };
        notify();
      }
    };

    // -- vault / all scope: the main-side index, via the plugin bridge -------
    const refreshVault = async (): Promise<void> => {
      try {
        // Asked first: a round that ends in between pushes `index-updated`.
        const index = (await api.backend.invoke('index-state')) as { building?: boolean; unread?: Record<string, readonly string[]> } | undefined;
        state.indexBuilding = index?.building === true;
        state.unread = index?.unread ?? {};
        const [tasks, vaults, config] = await Promise.all([
          api.backend.invoke('list') as Promise<TaskRecord[]>,
          api.vault.listVaults(),
          api.appConfig.get(),
        ]);
        state.vaultTasks = tasks ?? [];
        state.tasksComplete = index?.building !== true;
        leftOut = { ...leftOut, templateDirs: [config.templates.dir, config.templates.promptsDir] };
        vaultNames = new Map(vaults.map((v) => [v.id, v.name]));
        activeVaultId = vaults.find((v) => v.active)?.id ?? null;
        knownVaults = vaults;
      } catch {
        state.vaultTasks = [];
        state.tasksComplete = false;
      }
      notify();
      void judgeTabs();
      // The index settled — re-evaluate the daily due-date digest (req-65).
      void reminders?.check();
    };
    void refreshVault();
    // MCP writes / raw writes / manual refresh (no file watcher, ADR-0018).
    api.vault.onChanged(() => void refreshVault());
    // The main-side index builds in the background now (activation no
    // longer waits for it) — this push re-pulls the vault list once the
    // boot sweep finishes, even when no vault-change event fired for it.
    api.backend.on('index-updated', () => void refreshVault());

    const unread = (query: FindQuery): readonly string[] => {
      if (query.scope === 'file') {
        return [];
      }
      const inScope = taskScopeVaults(query.scope, knownVaults);
      return Object.entries(state.unread).flatMap(([id, names]) => (inScope === null || inScope.has(id) ? names : []));
    };

    /** The tasks the panel's filter selects, with its choices. */
    const visibleTasks = (query: FindQuery): TaskRecord[] => {
      let base: TaskRecord[];
      if (query.scope === 'file') {
        base =
          state.activePath === null
            ? []
            : scanTasks(state.activePath, state.activeBuffer, state.activeVault ?? '');
      } else {
        // Vault scope: the active vault with the notes folder beside it, at pull time.
        // All scope: every known vault. The list is scoped client-side so
        // the active vault is never stale.
        const inScope = taskScopeVaults(query.scope, knownVaults);
        const disk =
          inScope === null
            ? state.vaultTasks
            : state.vaultTasks.filter((t) => inScope.has(t.vaultId));
        base = withOpenBufferHits(disk, api.documents.list(), inScope, leftOut);
      }
      return filterVisibleTasks(base, {
        kinds: state.kinds,
        hideDone: state.hideDone,
        queryTags: query.tags,
        queryText: query.text,
        sort: state.sort,
      });
    };

    // -- mutating a task line ---------------------------------------------------
    const change = async (task: TaskRecord, what: TaskChange): Promise<void> => {
      const outcome = await changeTask(
        {
          documents: api.documents,
          changeClosed: (closed, how) =>
            (api.backend.invoke('change', { task: closed, change: how }) as Promise<boolean>).catch(() => false),
        },
        task,
        what,
      );
      if (outcome !== 'changed') {
        api.ui.toast({ kind: 'error', text: api.i18n.t(`tasks.change.${outcome}`, { note: task.path }) });
        void refreshVault();
      }
    };

    // -- Mod+Enter toggle + the Selection-menu row -----------------------------
    api.editor.registerExtension('both', () => taskToggleExtension(api.editor.cm));
    // Due/priority completion on task lines (req-37).
    useTaskText(api.i18n.t);
    useOverlays((element) => api.ui.holdOverlay(element));
    useDatePicker((options) => api.ui.pickDate(options));
    api.editor.registerExtension('both', () => taskCompletionExtension(api.editor.cm));
    api.editor.registerExtension('both', () => taskMetaExtension(api.editor.cm));
    // The tokens as badges in Live Preview (req-472).
    api.editor.registerExtension('both', () => taskBadgeExtension(api));
    api.editor.registerExtension('both', () => dayRedrawExtension(api.editor.cm));
    // The list's groups and due marks are relative to today.
    stopDayWatch = onDayChange(notify);
    api.ui.registerMenuContributions([
      {
        menu: 'selection',
        label: api.i18n.t('tasks.menu.toggle_done'),
        hint: api.i18n.t('tasks.menu.toggle_done.keys'),
        run: () => {
          toggleInFocusedSurface(api.editor.cm);
        },
      },
    ]);

    // -- the panel ----------------------------------------------------------------
    const panel = new TasksPanel(api, {
      visibleTasks,
      indexBuilding: () => state.indexBuilding,
      unread,
      withNotes: () => frontVaultIds(knownVaults).length > 1,
      prefs: () => ({ scope: panelScope(state.scope), hideDone: state.hideDone, kinds: state.kinds, sort: state.sort }),
      setScope: (scope) => {
        state.scope = scope === 'file' ? 'document' : scope;
        notify();
      },
      setHideDone: (hide) => {
        state.hideDone = hide;
        notify();
      },
      toggleKind: (kind) => {
        const next = state.kinds.includes(kind)
          ? state.kinds.filter((k) => k !== kind)
          : [...state.kinds, kind];
        // Never let the selection reach empty -- that would hide everything.
        if (next.length > 0) {
          state.kinds = next;
          notify();
        }
      },
      setSort: (sort) => {
        state.sort = sort;
        notify();
      },
      vaultName: (vaultId) => vaultNames.get(vaultId) ?? vaultId,
      activeVaultId: () => activeVaultId,
      toggleTask: (task) => change(task, { kind: 'done', done: !task.done }),
      changeTaskDue: (task, due) => change(task, { kind: 'due', due }),
      changeTaskPriority: (task, priority) => change(task, { kind: 'priority', priority }),
      onChange: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    });
    api.ui.registerWidget(panel.widget);
    api.commands.register({ id: 'tasks.open', label: api.i18n.t('tasks.panel.command'), run: () => panel.open() });
  },

  deactivate() {
    // The reminder interval must not outlive the plugin (a leaking timer);
    // every registration's unsubscribe the host already runs.
    reminders?.stop();
    reminders = null;
    stopDayWatch();
    window.clearTimeout(resting);
  },
};

export default plugin;
