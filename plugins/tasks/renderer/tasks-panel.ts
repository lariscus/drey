// i18n: catalog
import type { DreyPluginApi, FindQuery, PanelMenuRow, PluginWidgetContrib } from '../../../shared/plugin-api/renderer';
import { formatDate } from '../../../shared/timestamp.js';
import type { TaskRecord } from '../shared/tasks.js';
import { button, el } from './dom.js';
import { dueState } from './marks.js';
import type { TaskList } from './task-list.js';
import { taskRow } from './task-row.js';

const SORTS = [
  ['file', 'tasks.panel.sort.file'],
  ['due', 'tasks.panel.sort.due'],
  ['priority', 'tasks.panel.sort.priority'],
] as const;

const DUE_GROUPS = ['overdue', 'today', 'later', 'none'] as const;

/** One group of the list. One that can wait begins folded, where another stands above it. */
interface Group {
  readonly key: string;
  readonly head: readonly HTMLElement[];
  readonly title?: string;
  readonly canWait?: boolean;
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
  /** The groups that are folded other than they begin. */
  private readonly flipped = new Set<string>();

  constructor(
    private readonly api: DreyPluginApi,
    private readonly list: TaskList,
  ) {
    this.query = { tags: [], text: '', scope: list.prefs.scope };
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
    const count = this.list.select(this.query).filter((task) => !task.done).length;
    return count === 0
      ? null
      : this.api.i18n.t(this.query.scope === 'file' ? 'tasks.panel.status.open_note' : 'tasks.panel.status.open', {
          count,
        });
  }

  private moreButton(at: HTMLElement): () => void {
    const t = this.api.i18n.t;
    const toggle = (kind: TaskRecord['kind']): void => {
      const { kinds } = this.list.prefs;
      const next = kinds.includes(kind) ? kinds.filter((other) => other !== kind) : [...kinds, kind];
      // Without any kind the list would be empty, with no sign of why.
      if (next.length > 0) {
        this.list.choose({ kinds: next });
      }
    };
    const row = (kind: TaskRecord['kind'], label: string): PanelMenuRow => ({
      kind: 'check',
      label,
      checked: this.list.prefs.kinds.includes(kind),
      run: () => toggle(kind),
    });
    const more = this.menuButton('more-horizontal', t('tasks.panel.more'), () => [
      row('checkbox', t('tasks.panel.menu.checkbox_tasks')),
      row('tag', t('tasks.panel.menu.task_lines')),
    ]);
    at.appendChild(more);
    return () => more.remove();
  }

  private orderButton(): HTMLButtonElement {
    const { list } = this;
    const t = this.api.i18n.t;
    return this.menuButton('arrow-up-down', t('tasks.panel.menu.order'), () =>
      SORTS.map(([sort, label]) => ({
        kind: 'check',
        label: t(label),
        checked: list.prefs.sort === sort,
        run: () => list.choose({ sort }),
      })),
    );
  }

  /** An icon that opens a menu of the panel, and closes it again. */
  private menuButton(icon: string, label: string, rows: () => PanelMenuRow[]): HTMLButtonElement {
    let close: (() => void) | null = null;
    const toggle = (at: HTMLElement): void => {
      if (close !== null) {
        close();
      } else {
        close = this.api.ui.openPanelMenu(at, rows(), () => (close = null));
      }
    };
    const opener = button('icon-btn', toggle, label);
    opener.appendChild(this.api.ui.icon(icon));
    opener.setAttribute('aria-haspopup', 'menu');
    opener.setAttribute('aria-expanded', 'false');
    return opener;
  }

  private mount(body: HTMLElement): () => void {
    const { api, list } = this;
    const t = api.i18n.t;
    body.classList.add('tasks-panel');
    const header = api.ui.createFindHeader({
      icon: 'filter',
      label: t('tasks.panel.filter'),
      query: this.query,
      onChange: (query, cause) => {
        this.query = query;
        if (cause === 'scope') {
          list.choose({ scope: query.scope });
        }
        render();
      },
    });
    const done = button(
      'icon-btn',
      () => list.choose({ hideDone: !list.prefs.hideDone }),
      t('tasks.panel.menu.show_done'),
    );
    done.appendChild(api.ui.icon('circle-check'));
    header.actions.append(done, this.orderButton());
    const rows = el('div', 'find-list find-tasks');
    header.attachList(rows);
    const foot = el('div', 'find-foot');
    body.append(header.element, rows, foot);
    this.focusField = () => header.focus();

    let drawn = '';
    const render = (): void => {
      header.show(this.query, { withNotes: list.withNotes });
      done.setAttribute('aria-pressed', String(!list.prefs.hideDone));
      const tasks = list.select(this.query);
      const gaps = this.gaps();
      // With the day: the groups and the marks go by it.
      const shows = JSON.stringify([tasks, list.prefs, gaps, list.activeVaultId, formatDate(new Date())]);
      if (shows === drawn) {
        return;
      }
      drawn = shows;
      foot.hidden = gaps === '';
      foot.replaceChildren(api.ui.icon('triangle-alert'), el('span', '', gaps));
      api.ui.refreshStatus();
      // "No tasks" would be a claim that an index with gaps cannot make.
      const nothing = gaps === '' ? [api.ui.state({ kind: 'empty', text: t('tasks.panel.empty') })] : [];
      redraw(rows, tasks.length > 0 ? this.rows(tasks) : nothing);
      header.announce(this.status() ?? rows.textContent);
    };
    const stop = list.onChange(render);
    render();
    this.takeFocus();
    return () => {
      stop();
      header.dispose();
      this.focusField = null;
    };
  }

  private gaps(): string {
    const t = this.api.i18n.t;
    const { building, unread } = this.list.gaps(this.query.scope);
    const places = Object.values(unread).flat().join(', ');
    return [
      ...(building ? [t('tasks.panel.index_building')] : []),
      ...(places === '' ? [] : [t('tasks.panel.unread', { places })]),
    ].join(' ');
  }

  private rows(tasks: readonly TaskRecord[]): HTMLElement[] {
    const { sort } = this.list.prefs;
    if (sort === 'priority' || (sort === 'file' && this.query.scope === 'file')) {
      return tasks.map((task) => taskRow(this.api, this.list, task));
    }
    return (sort === 'due' ? this.dueGroups(tasks) : this.noteGroups(tasks)).map((group, at) =>
      this.group(group, at > 0 && group.canWait === true),
    );
  }

  private dueGroups(tasks: readonly TaskRecord[]): Group[] {
    const groupOf = ({ due }: TaskRecord): (typeof DUE_GROUPS)[number] => {
      const state = due === null ? 'none' : dueState(due);
      return state === 'future' ? 'later' : state;
    };
    return DUE_GROUPS.map((key) => ({
      key,
      head: [el('span', 'find-group-name', this.api.i18n.lookup(`tasks.panel.group.${key}`))],
      canWait: key === 'later' || key === 'none',
      tasks: tasks.filter((task) => groupOf(task) === key),
    })).filter((group) => group.tasks.length > 0);
  }

  /** One group per note, in the order of the list. */
  private noteGroups(tasks: readonly TaskRecord[]): Group[] {
    const groups = new Map<string, TaskRecord[]>();
    for (const task of tasks) {
      const key = `${task.vaultId} ${task.path}`;
      groups.set(key, [...(groups.get(key) ?? []), task]);
    }
    return [...groups].map(([key, own]) => {
      const { path, vaultId } = own[0]!;
      const cut = path.lastIndexOf('/');
      const head = [el('span', 'find-group-name', path.slice(cut + 1))];
      if (cut > 0) {
        head.push(el('span', 'find-group-folder', path.slice(0, cut)));
      }
      if (vaultId !== this.list.activeVaultId) {
        head.push(el('span', 'find-group-vault', this.list.vaultName(vaultId)));
      }
      return { key, title: path, head, tasks: own };
    });
  }

  private group({ key, head, title = '', tasks }: Group, startsFolded: boolean): HTMLElement {
    const rows = el('div', 'find-group-rows');
    rows.hidden = startsFolded !== this.flipped.has(key);
    rows.append(...tasks.map((task) => taskRow(this.api, this.list, task)));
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
    fold.title = title;
    fold.dataset['findRow'] = key;
    fold.setAttribute('aria-expanded', String(!rows.hidden));
    const line = el('div', 'find-group-line');
    line.dataset['findLine'] = '';
    line.appendChild(fold);
    const group = el('div', 'find-group');
    group.append(line, rows);
    return group;
  }
}

/** Puts other rows into the list; it keeps its place, and the focus its row where that is still there. */
function redraw(list: HTMLElement, content: readonly HTMLElement[]): void {
  const focused = list.contains(document.activeElement)
    ? document.activeElement!.closest('[data-find-line]')?.querySelector<HTMLElement>('[data-find-row]')?.dataset[
        'findRow'
      ]
    : undefined;
  const top = list.scrollTop;
  list.replaceChildren(...content);
  list.scrollTop = top;
  if (focused !== undefined) {
    const rows = [...list.querySelectorAll<HTMLElement>('[data-find-row]')];
    (rows.find((row) => row.dataset['findRow'] === focused) ?? rows[0])?.focus();
  }
}
