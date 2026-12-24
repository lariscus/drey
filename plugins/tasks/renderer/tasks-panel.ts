// i18n: catalog
import type { DreyPluginApi, FindQuery, PanelMenuRow, PluginWidgetContrib } from '../../../shared/plugin-api/renderer';
import type { TaskKind, TaskRecord } from '../shared/tasks.js';
import { button, el } from './dom.js';
import type { TaskSort } from './filter.js';
import { groupByDue, groupByNote, type DueGroupId } from './groups.js';
import { taskRow, type TaskActions } from './task-row.js';

/** What the panel needs from the plugin: the tasks, the owner's choices, and the changes. */
export interface TasksPanelHost extends TaskActions {
  /** The tasks the filter selects, in the chosen order. */
  visibleTasks(query: FindQuery): TaskRecord[];
  /** Whether the index behind the folder and the workspace is still in its first round. */
  indexBuilding(): boolean;
  /** What of the folders the filter covers could not be read, by name. */
  unread(query: FindQuery): readonly string[];
  /** Whether *Folder* covers the notes folder too. */
  withNotes(): boolean;
  prefs(): { readonly scope: FindQuery['scope']; readonly hideDone: boolean; readonly kinds: readonly TaskKind[]; readonly sort: TaskSort };
  setScope(scope: FindQuery['scope']): void;
  setHideDone(hide: boolean): void;
  toggleKind(kind: TaskKind): void;
  setSort(sort: TaskSort): void;
  vaultName(vaultId: string): string;
  activeVaultId(): string | null;
  /** Fires when the tasks or the choices change. */
  onChange(listener: () => void): () => void;
}

const SORTS = [
  ['file', 'tasks.panel.sort.file'],
  ['due', 'tasks.panel.sort.due'],
  ['priority', 'tasks.panel.sort.priority'],
] as const;

/** The groups that can wait, by due date. */
const LATER: readonly string[] = ['later', 'none'] satisfies DueGroupId[];

/** One group of the list. */
interface Group {
  readonly key: string;
  readonly head: readonly HTMLElement[];
  readonly title?: string;
  readonly tasks: readonly TaskRecord[];
}

/**
 * The panel `tasks`: a filter and a scope of its own above the list of tasks. A search does not touch it. The list is
 * drawn anew only when it changed, so typing in a note moves nothing here.
 */
export class TasksPanel {
  private query: FindQuery;
  private focusField: (() => void) | null = null;
  private focusWaits = false;
  /** The groups folded other than they begin: *Later* and *No date* begin folded where another group stands above them. */
  private readonly flipped = new Set<string>();

  constructor(
    private readonly api: DreyPluginApi,
    private readonly host: TasksPanelHost,
  ) {
    this.query = { tags: [], text: '', scope: host.prefs().scope };
  }

  get widget(): PluginWidgetContrib {
    return {
      id: 'tasks',
      title: this.api.i18n.t('tasks.panel.title'),
      icon: 'check-square',
      defaultDock: 'right',
      defaultOpen: false,
      defaultFlex: 200,
      order: 35,
      flush: true,
      tabView: true,
      status: () => this.status(),
      headerActions: (at) => this.moreButton(at),
      mount: (body) => this.mount(body),
    };
  }

  /** Shows the panel with the focus in its filter. */
  open(): void {
    this.focusWaits = true;
    this.api.ui.revealWidget('tasks');
    window.setTimeout(() => this.takeFocus(), 0);
  }

  private takeFocus(): void {
    if (this.focusWaits && this.focusField !== null) {
      this.focusWaits = false;
      this.focusField();
    }
  }

  private status(): string | null {
    const count = this.host.visibleTasks(this.query).filter((task) => !task.done).length;
    return count === 0 ? null : this.api.i18n.t(this.query.scope === 'file' ? 'tasks.panel.status.open_note' : 'tasks.panel.status.open', { count });
  }

  private moreButton(at: HTMLElement): () => void {
    const kind = (id: TaskKind, label: string): PanelMenuRow => ({ kind: 'check', label, checked: this.host.prefs().kinds.includes(id), run: () => this.host.toggleKind(id) });
    const t = this.api.i18n.t;
    const more = this.menuButton('more-horizontal', t('tasks.panel.more'), () => [
      kind('checkbox', t('tasks.panel.menu.checkbox_tasks')),
      kind('tag', t('tasks.panel.menu.task_lines')),
    ]);
    at.appendChild(more);
    return () => more.remove();
  }

  /** An icon that opens a menu of the panel, and closes it again. */
  private menuButton(icon: string, label: string, rows: () => PanelMenuRow[]): HTMLButtonElement {
    let close: (() => void) | null = null;
    const opener = button(
      'icon-btn',
      (at) => {
        if (close !== null) {
          close();
        } else {
          close = this.api.ui.openPanelMenu(at, rows(), () => (close = null));
        }
      },
      label,
    );
    opener.appendChild(this.api.ui.icon(icon));
    opener.setAttribute('aria-haspopup', 'menu');
    opener.setAttribute('aria-expanded', 'false');
    return opener;
  }

  private mount(body: HTMLElement): () => void {
    const { api, host } = this;
    const t = api.i18n.t;
    body.classList.add('tasks-panel');
    const header = api.ui.createFindHeader({
      icon: 'filter',
      label: t('tasks.panel.filter'),
      query: this.query,
      onChange: (query, cause) => {
        this.query = query;
        if (cause === 'scope') {
          host.setScope(query.scope);
        }
        render();
      },
    });
    const done = button('icon-btn', () => host.setHideDone(!host.prefs().hideDone), t('tasks.panel.menu.show_done'));
    done.appendChild(api.ui.icon('circle-check'));
    const sort = this.menuButton('arrow-up-down', t('tasks.panel.menu.order'), () =>
      SORTS.map(([id, label]) => ({ kind: 'check', label: t(label), checked: host.prefs().sort === id, run: () => host.setSort(id) })),
    );
    header.actions.append(done, sort);
    const list = el('div', 'find-list find-tasks');
    header.attachList(list);
    const foot = el('div', 'find-foot');
    body.append(header.element, list, foot);
    this.focusField = () => header.focus();

    let drawn = '';
    const render = (): void => {
      header.show(this.query, { withNotes: host.withNotes() });
      done.setAttribute('aria-pressed', String(!host.prefs().hideDone));
      const tasks = host.visibleTasks(this.query);
      this.drawFoot(foot);
      const shows = JSON.stringify([tasks, host.prefs(), foot.textContent, host.activeVaultId()]);
      if (shows === drawn) {
        return;
      }
      drawn = shows;
      api.ui.refreshStatus();
      redraw(list, tasks.length > 0 ? this.rows(tasks) : this.nothing());
      header.announce(this.status() ?? list.textContent);
    };
    const stop = host.onChange(render);
    render();
    this.takeFocus();
    return () => {
      stop();
      header.dispose();
      this.focusField = null;
    };
  }

  /** A note's own tasks are read from its tab; only the other scopes wait for the index. */
  private gaps(): string[] {
    const t = this.api.i18n.t;
    const unread = this.host.unread(this.query);
    return [
      ...(this.query.scope !== 'file' && this.host.indexBuilding() ? [t('tasks.panel.index_building')] : []),
      ...(unread.length > 0 ? [t('tasks.panel.unread', { places: unread.join(', ') })] : []),
    ];
  }

  private drawFoot(foot: HTMLElement): void {
    const text = this.gaps().join(' ');
    foot.hidden = text === '';
    if (foot.textContent !== text) {
      foot.replaceChildren(this.api.ui.icon('triangle-alert'), el('span', '', text));
    }
  }

  /** "No tasks" would be a claim that an index with gaps cannot make. */
  private nothing(): HTMLElement[] {
    return this.gaps().length > 0 ? [] : [this.api.ui.state({ kind: 'empty', text: this.api.i18n.t('tasks.panel.empty') })];
  }

  private rows(tasks: readonly TaskRecord[]): HTMLElement[] {
    const { sort } = this.host.prefs();
    if (sort === 'priority' || (sort === 'file' && this.query.scope === 'file')) {
      return tasks.map((task) => taskRow(this.api, this.host, task));
    }
    const groups = sort === 'due' ? this.dueGroups(tasks) : this.noteGroups(tasks);
    return groups.map((group, index) => this.group(group, index > 0 && LATER.includes(group.key)));
  }

  private dueGroups(tasks: readonly TaskRecord[]): Group[] {
    return groupByDue(tasks).map(({ id, tasks: own }) => ({ key: id, head: [el('span', 'find-group-name', this.api.i18n.lookup(`tasks.panel.group.${id}`))], tasks: own }));
  }

  private noteGroups(tasks: readonly TaskRecord[]): Group[] {
    return groupByNote(tasks).map(({ key, vaultId, name, folder, path, tasks: own }) => ({
      key,
      title: path,
      head: [
        el('span', 'find-group-name', name),
        ...(folder === '' ? [] : [el('span', 'find-group-folder', folder)]),
        ...(vaultId === this.host.activeVaultId() ? [] : [el('span', 'find-group-vault', this.host.vaultName(vaultId))]),
      ],
      tasks: own,
    }));
  }

  private group({ key, head, title, tasks }: Group, startsFolded: boolean): HTMLElement {
    const rows = el('div', 'find-group-rows');
    rows.hidden = startsFolded !== this.flipped.has(key);
    rows.append(...tasks.map((task) => taskRow(this.api, this.host, task)));
    const fold = button('find-group-head', () => {
      rows.hidden = !rows.hidden;
      fold.setAttribute('aria-expanded', String(!rows.hidden));
      if (!this.flipped.delete(key)) {
        this.flipped.add(key);
      }
    });
    const chevron = el('span', 'find-chevron');
    chevron.appendChild(this.api.ui.icon('chevron-down'));
    fold.append(chevron, ...head, el('span', 'find-group-count', String(tasks.length)));
    fold.title = title ?? '';
    fold.dataset['findRow'] = key;
    fold.setAttribute('aria-expanded', String(!rows.hidden));
    const line = el('div', 'find-group-line');
    line.dataset['findLine'] = '';
    line.appendChild(fold);
    const wrap = el('div', 'find-group');
    wrap.append(line, rows);
    return wrap;
  }
}

/** Puts other rows into the list; it keeps its place, and the focus its row where that is still there. */
function redraw(list: HTMLElement, content: readonly HTMLElement[]): void {
  const at = list.contains(document.activeElement) ? (document.activeElement as HTMLElement).closest('[data-find-line]')?.querySelector<HTMLElement>('[data-find-row]') : null;
  const focused = at?.dataset['findRow'];
  const top = list.scrollTop;
  list.replaceChildren(...content);
  list.scrollTop = top;
  if (focused !== undefined) {
    const rows = [...list.querySelectorAll<HTMLElement>('[data-find-row]')];
    (rows.find((row) => row.dataset['findRow'] === focused) ?? rows[0])?.focus();
  }
}
