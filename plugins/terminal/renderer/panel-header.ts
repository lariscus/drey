// i18n: catalog
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import type { MessageKey } from '../../../shared/i18n';

/** One session tab as the header draws it. */
export interface TabView {
  readonly id: string;
  readonly label: string;
  readonly exited: boolean;
  readonly busy: boolean;
  readonly active: boolean;
  readonly tooltip: string;
  /** `terminal`, or the split's glyph when the tab holds several panes. */
  readonly glyph: 'terminal' | 'split-right' | 'split-down';
}

export interface HeaderView {
  readonly tabs: readonly TabView[];
  readonly maximized: boolean;
  /** There is a terminal to search in. */
  readonly findable: boolean;
}

export interface HeaderActions {
  activate(tabId: string): void;
  close(tabId: string): void;
  newTerminal(): void;
  pickProfile(anchor: HTMLElement): void;
  /** *More*: the tabs that do not fit, as a menu under `anchor`. */
  moreTabs(anchor: HTMLElement): void;
  splitRight(): void;
  splitDown(): void;
  find(): void;
  toggleMaximized(): void;
  kill(): void;
  /** Escape from the header: restore a maximized panel. */
  escape(): boolean;
}

/**
 * The panel header's two halves (req-601b): the title slot —
 * *Terminal*, the session tabs, *New terminal* and the profile chevron — and
 * the icon controls at the right: *Split right*, *Split down*, *Find*,
 * *Maximize panel* / *Restore panel size*, *Kill terminal*. The host keeps
 * the rest of the header (fold chevron, drag, menu).
 */
export class PanelHeader {
  private tabRow: HTMLElement | null = null;
  private maximizeButton: HTMLButtonElement | null = null;
  private moreButton: HTMLButtonElement | null = null;
  private findButton: HTMLButtonElement | null = null;
  private newButton: HTMLButtonElement | null = null;
  private overflowObserver: ResizeObserver | null = null;
  private view: HeaderView = { tabs: [], maximized: false, findable: false };

  constructor(
    private readonly api: DreyPluginApi,
    private readonly actions: HeaderActions,
  ) {}

  mountTitle(el: HTMLElement): () => void {
    const root = document.createElement('div');
    root.className = 'term-head';
    const title = document.createElement('span');
    title.className = 'term-title';
    title.textContent = this.api.i18n.t('terminal.doc.title');
    const tabs = document.createElement('div');
    tabs.className = 'term-tabs';
    tabs.setAttribute('role', 'tablist');
    tabs.setAttribute('aria-label', this.api.i18n.t('terminal.tabs.label'));
    this.tabRow = tabs;
    const add = this.iconButton('plus', 'terminal.cmd.new', () => this.actions.newTerminal());
    this.newButton = add;
    this.drawNew();
    const unlisten = this.api.commands.onShortcutsChange(() => this.drawNew());
    const chevron = this.iconButton('chevron-down', 'terminal.cmd.new_with_profile', () => this.actions.pickProfile(chevron));
    chevron.setAttribute('aria-haspopup', 'menu');
    const more = this.iconButton('more-horizontal', 'terminal.tabs.more', () => this.actions.moreTabs(more));
    more.classList.add('term-more');
    more.setAttribute('aria-haspopup', 'menu');
    more.hidden = true;
    this.moreButton = more;
    root.append(title, tabs, add, chevron, more);
    root.addEventListener('keydown', this.onKey);
    el.append(root);
    this.overflowObserver = new ResizeObserver(() => this.drawOverflow());
    this.overflowObserver.observe(tabs);
    this.drawTabs();
    return () => {
      this.overflowObserver?.disconnect();
      this.overflowObserver = null;
      unlisten();
      root.remove();
      this.tabRow = null;
      this.newButton = null;
      this.moreButton = null;
    };
  }

  mountActions(el: HTMLElement): () => void {
    const row = document.createElement('div');
    row.className = 'term-actions';
    this.findButton = this.iconButton('search', 'terminal.action.find', () => this.actions.find());
    this.maximizeButton = this.iconButton('chevron-up', 'terminal.action.maximize', () => this.actions.toggleMaximized());
    row.append(
      this.iconButton('split-right', 'terminal.action.split_right', () => this.actions.splitRight(), 'Alt+Shift+='),
      this.iconButton('split-down', 'terminal.action.split_down', () => this.actions.splitDown(), 'Alt+Shift+-'),
      this.findButton,
      this.maximizeButton,
      this.iconButton('trash', 'terminal.action.kill', () => this.actions.kill()),
    );
    row.addEventListener('keydown', this.onKey);
    el.append(row);
    this.drawMaximize();
    this.drawFind();
    return () => {
      row.remove();
      this.findButton = null;
      this.maximizeButton = null;
    };
  }

  update(view: HeaderView): void {
    this.view = view;
    this.drawTabs();
    this.drawMaximize();
    this.drawFind();
  }

  private readonly onKey = (event: KeyboardEvent): void => {
    if (event.key === 'Escape' && this.actions.escape()) {
      event.preventDefault();
      event.stopPropagation();
    }
  };

  private drawTabs(): void {
    const row = this.tabRow;
    if (row === null) {
      return;
    }
    row.replaceChildren(...this.view.tabs.map((tab) => this.tabElement(tab)));
    this.drawOverflow();
  }

  /** *More* shows while a tab is cut off (a narrow side dock, many sessions). */
  private drawOverflow(): void {
    const row = this.tabRow;
    if (row === null || this.moreButton === null) {
      return;
    }
    const labels = [...row.querySelectorAll<HTMLElement>('.term-tab-label')];
    const cut = labels.some((label) => label.scrollWidth > label.clientWidth + 1);
    this.moreButton.hidden = !(cut || row.scrollWidth > row.clientWidth + 1);
  }

  private tabElement(tab: TabView): HTMLElement {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'term-tab';
    button.classList.toggle('term-tab--active', tab.active);
    button.classList.toggle('term-tab--exited', tab.exited);
    button.setAttribute('role', 'tab');
    button.setAttribute('aria-selected', String(tab.active));
    button.title = tab.tooltip;
    button.dataset['tabId'] = tab.id;
    const label = document.createElement('span');
    label.className = 'term-tab-label';
    label.textContent = tab.label;
    const close = document.createElement('span');
    close.className = 'term-tab-x';
    close.setAttribute('role', 'button');
    const closeLabel = tab.busy ? this.api.i18n.t('terminal.state.busy') : this.api.i18n.t('terminal.action.close');
    close.title = closeLabel;
    close.setAttribute('aria-label', closeLabel);
    if (tab.busy) {
      const dot = document.createElement('span');
      dot.className = 'term-tab-busy';
      close.append(dot);
    } else {
      close.append(this.api.ui.icon('x'));
    }
    close.addEventListener('click', (event) => {
      event.stopPropagation();
      this.actions.close(tab.id);
    });
    button.append(this.api.ui.icon(tab.glyph), label, close);
    button.addEventListener('click', () => this.actions.activate(tab.id));
    button.addEventListener('auxclick', (event) => {
      if (event.button === 1) {
        this.actions.close(tab.id);
      }
    });
    return button;
  }

  private drawMaximize(): void {
    const button = this.maximizeButton;
    if (button === null) {
      return;
    }
    const key: MessageKey = this.view.maximized ? 'terminal.action.restore' : 'terminal.action.maximize';
    button.replaceChildren(this.api.ui.icon(this.view.maximized ? 'chevron-down' : 'chevron-up'));
    button.title = this.api.i18n.t(key);
    button.setAttribute('aria-label', this.api.i18n.t(key));
    button.classList.toggle('on', this.view.maximized);
  }

  /** *New terminal* names the shortcut it has now: the owner can change it. */
  private drawNew(): void {
    if (this.newButton !== null) {
      this.newButton.title = this.withShortcut(this.api.i18n.t('terminal.cmd.new'), this.api.commands.shortcut('terminal.new'));
    }
  }

  private withShortcut(label: string, shortcut = ''): string {
    return shortcut === '' ? label : this.api.i18n.t('terminal.action.with_shortcut', { label, shortcut });
  }

  private drawFind(): void {
    const button = this.findButton;
    if (button === null) {
      return;
    }
    const t = this.api.i18n.t.bind(this.api.i18n);
    button.disabled = !this.view.findable;
    button.title = this.view.findable
      ? this.withShortcut(t('terminal.action.find'), 'Ctrl+F')
      : t('terminal.find.no_terminal');
  }

  private iconButton(icon: string, key: MessageKey, run: () => void, shortcut?: string): HTMLButtonElement {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'icon-btn';
    const label = this.api.i18n.t(key);
    button.title = this.withShortcut(label, shortcut);
    button.setAttribute('aria-label', label);
    button.append(this.api.ui.icon(icon));
    button.addEventListener('click', run);
    return button;
  }
}
