// i18n: catalog
import type { DreyPluginApi, TerminalAppearance } from '../../../shared/plugin-api/renderer';
import type { KeptTerminalsResult, TerminalProfile } from '../shared/protocol';
import { loadAppearance } from './appearance';
import { panelChord } from './chords';
import { askBeforeClosing } from './close-ask';
import { FirstSight } from './first-sight';
import { openTerminalMenu } from './menu';
import { PaneSession } from './pane-session';
import type { SplitDirection } from './pane-tree';
import type { SavedSession } from './session-state';
import { PanelBody } from './panel-body';
import { PanelHeader } from './panel-header';
import { PanelStatus } from './panel-status';
import { watchOwner } from './owner-watch';
import { openMoreMenu, openPaneMenu, profileMenuEntries } from './panel-menus';
import { LayoutTeller, layoutToKeep, restoreKept, type PaneStart } from './kept-tabs';
import { restoreTabs, SessionKeeper } from './session-keeper';
import { SessionRouter } from './session-router';
import { TerminalTabs, type PaneState } from './tab-model';
import { tabView } from './tab-view';
import type { TypeProblem } from './type-command';

export interface TerminalPanelDeps {
  readonly widgetId: string;
  /** Every profile main offers, hidden ones included, the default first. */
  profiles(): Promise<readonly TerminalProfile[]>;
  /** Where *New terminal* starts: the active vault's root, null without one. */
  startFolder(): Promise<string | null>;
  /** Where restored panes start, read once per restore: a saved folder → the folder to use (D-181). */
  restoredFolders(): Promise<(saved: string) => string>;
}

/**
 * The *Terminal* dock panel (req-601b/c): owns the tabs model,
 * one `PaneSession` per pane, the header, the body and the two status-bar
 * items; asks before closing a running program and keeps the layout for the
 * next start.
 */
export class TerminalPanel {
  readonly router = new SessionRouter();
  readonly header: PanelHeader;
  private readonly tabs = new TerminalTabs();
  private readonly sessions = new Map<string, PaneSession>();
  private readonly keeper: SessionKeeper;
  private readonly layout = new LayoutTeller((layout) => this.api.backend.invoke('layout', layout));
  private body: PanelBody | null = null;
  private readonly status: PanelStatus;
  private hasFocus = false;
  private readonly first: FirstSight;
  private closeMenu: (() => void) | null = null;
  private appearance: Promise<TerminalAppearance> | null = null;

  constructor(
    private readonly api: DreyPluginApi,
    private readonly deps: TerminalPanelDeps,
  ) {
    this.keeper = new SessionKeeper(api);
    this.first = new FirstSight(
      () => this.look(),
      () => this.open(),
      () => this.tabs.tabs.length === 0,
    );
    this.header = new PanelHeader(api, {
      activate: (tabId) => this.activate(tabId),
      close: (tabId) => void this.closeTab(tabId),
      newTerminal: () => void this.newTerminal(),
      pickProfile: (anchor) => void this.pickProfile(anchor),
      moreTabs: (anchor) => this.moreTabs(anchor),
      splitRight: () => void this.split('right'),
      splitDown: () => void this.split('down'),
      find: () => this.sessions.get(this.tabs.focusedPane?.id ?? '')?.find(),
      toggleMaximized: () => this.toggleMaximized(),
      kill: () => void this.closePane(this.tabs.focusedPane?.id ?? ''),
      escape: () => this.restoreSize(),
    });
    this.status = new PanelStatus(api);
    api.ui.onPanelMaximizedChange(() => this.render());
  }

  mount(el: HTMLElement): () => void {
    const body = new PanelBody();
    const element = body.element;
    element.addEventListener('focusin', () => this.setFocus(true));
    element.addEventListener('focusout', (event) => {
      if (!element.contains(event.relatedTarget as Node | null)) {
        this.setFocus(false);
      }
    });
    element.addEventListener('contextmenu', (event) => {
      const session = [...this.sessions.values()].find((candidate) => candidate.element.contains(event.target as Node));
      openPaneMenu(this.api, event, session?.handle ?? null);
    });
    el.append(element);
    this.body = body;
    // The first time the panel is seen, the saved tabs come back, or one new terminal starts (VS Code's way) --
    // unless *New terminal* is what shows it: that terminal is the one then (`FirstSight`).
    const seen = new ResizeObserver(() => {
      if (element.clientHeight > 0) {
        this.first.seen();
      }
    });
    seen.observe(element);
    this.render();
    // Only the drawing goes: a panel moved to another dock or out of the view keeps its shells and shows them again.
    return () => {
      seen.disconnect();
      body.clear();
      element.remove();
      this.body = null;
      this.setFocus(false);
    };
  }

  /** The window is about to start over on another workspace: main has to know how the terminals stand before. */
  handOver(): Promise<void> {
    return this.layout.say(this.placed(), true);
  }

  private placed(): SavedSession {
    return layoutToKeep(this.tabs, (id) => this.sessions.get(id)?.liveSession ?? null);
  }

  /** The plugin goes: every shell ends. */
  dispose(): void {
    for (const session of this.sessions.values()) {
      session.dispose();
    }
    this.sessions.clear();
    void this.api.backend.invoke('endKept', null).catch(() => undefined);
    this.status.show(null, null);
  }

  /** The first look: the terminals that ran on (ADR-0149), else the saved tabs with new shells (req-601c). */
  private async look(): Promise<void> {
    const owner = watchOwner(() => this.body?.element ?? null);
    const saved = await this.keeper.load();
    const kept = await this.kept();
    await Promise.all((await this.starts(saved, kept)).map(({ pane, sessionId }) => this.startPane(pane, sessionId)));
    owner.stop();
    if (!owner.wentOn()) {
      this.focusActive();
    }
  }

  private async kept(): Promise<KeptTerminalsResult | null> {
    return (await this.api.backend.invoke('kept', null).catch(() => null)) as KeptTerminalsResult | null;
  }

  /** Terminals that ran on were found late: they come beside the tabs there are. The first look asks for them by itself. */
  async takeFound(): Promise<void> {
    if (!this.first.begun) {
      return;
    }
    await this.first.beforeRequest();
    const kept = await this.kept();
    if (kept !== null && kept.sessions.length > 0) {
      const front = this.tabs.activeTab;
      const starts = restoreKept(this.tabs, kept, await this.deps.profiles());
      if (front !== null) {
        this.tabs.activate(front.id);
      }
      await Promise.all(starts.map(({ pane, sessionId }) => this.startPane(pane, sessionId)));
    }
  }

  private async starts(saved: SavedSession | null, kept: KeptTerminalsResult | null): Promise<PaneStart[]> {
    if (kept !== null && kept.sessions.length > 0) {
      return restoreKept(this.tabs, kept, await this.deps.profiles());
    }
    if (saved === null || kept?.elsewhere === true) {
      return [];
    }
    return restoreTabs(this.tabs, saved, await this.deps.profiles(), await this.deps.restoredFolders()).map((pane) => ({ pane }));
  }

  /**
   * *New terminal*: a tab with `profile` (else the default) in the active vault's root. The panel may never have
   * been seen -- a view of the frame opens its bottom dock folded (D-185) --, so this call shows it: the saved
   * tabs come back first, and the first sight opens no terminal of its own beside this one (`FirstSight`).
   */
  async newTerminal(profile?: TerminalProfile): Promise<void> {
    this.api.ui.revealWidget(this.deps.widgetId);
    await this.first.beforeRequest();
    await this.open(profile);
  }

  /** *Open in terminal* of the Files panel: a tab in this very folder; when main refuses it, the pane says why. */
  async openFolder(folder: string): Promise<void> {
    this.api.ui.revealWidget(this.deps.widgetId);
    await this.first.beforeRequest();
    await this.open(undefined, folder);
  }

  /** Opens a tab with `profile` (else the default) in `folder` (else the active vault's root), and starts its shell. */
  private async open(profile?: TerminalProfile, folder?: string): Promise<void> {
    const [cwd, profiles] = await Promise.all([folder ?? this.deps.startFolder(), this.deps.profiles()]);
    const shown = profiles.filter((candidate) => !candidate.hidden);
    const chosen = profile ?? shown.find((candidate) => candidate.isDefault) ?? shown[0];
    if (cwd === null || chosen === undefined) {
      if (this.tabs.tabs.length === 0) {
        this.body?.showNotice(this.api.ui.state({ kind: 'empty', text: this.api.i18n.t('terminal.state.no_folder') }));
      }
      return;
    }
    await this.startPane(this.tabs.addTab({ profileId: chosen.id, profileName: chosen.name, cwd, ...(folder === undefined ? {} : { here: true }) }));
  }

  /**
   * `terminal.takeRun` (req-988): a command run of this window moves into a tab of its own — the same
   * run, its output so far and on. The tab's profile and folder are the default ones, for a Restart after it ends.
   */
  async takeRun(runId: string): Promise<void> {
    this.api.ui.revealWidget(this.deps.widgetId);
    await this.first.beforeRequest();
    const [cwd, profiles] = await Promise.all([this.deps.startFolder(), this.deps.profiles()]);
    const shown = profiles.filter((candidate) => !candidate.hidden);
    const chosen = shown.find((candidate) => candidate.isDefault) ?? shown[0];
    if (chosen === undefined) {
      return;
    }
    await this.startPane(this.tabs.addTab({ profileId: chosen.id, profileName: chosen.name, cwd: cwd ?? '' }), runId);
  }

  /** `terminal.typeCommand`: always a tab of its own, for only a new shell is known to stand at its prompt. Null once the command stands there. */
  async typeCommand({ profileId, profileName }: { profileId: string; profileName: string }, cwd: string, command: string): Promise<TypeProblem | null> {
    this.api.ui.revealWidget(this.deps.widgetId);
    await this.first.beforeRequest();
    const session = await this.startPane(this.tabs.addTab({ profileId, profileName, cwd }), undefined, command);
    return session.typed;
  }

  /** Settings → Terminal changed the look: every open terminal takes it, and so do new ones. */
  applyAppearance(appearance: TerminalAppearance): void {
    this.appearance = Promise.resolve(appearance);
    for (const session of this.sessions.values()) {
      session.handle?.configure(appearance);
    }
  }

  /** *New terminal with profile*: the menu under the chevron (or at the panel's top-left). */
  async pickProfile(anchor: HTMLElement | null): Promise<void> {
    if (this.closeMenu !== null && document.querySelector('.term-menu') !== null) {
      this.closeMenu();
      this.closeMenu = null;
      return;
    }
    const profiles = await this.deps.profiles();
    const box = (anchor ?? this.body?.element)?.getBoundingClientRect();
    const entries = profileMenuEntries(
      this.api,
      profiles,
      (profile) => void this.newTerminal(profile),
      () => this.api.commands.run('settings.open', { category: 'terminal' }),
    );
    // The chevron stays filled while its menu is open (board Picker).
    const onClose = (): void => {
      anchor?.classList.remove('on');
      anchor?.setAttribute('aria-expanded', 'false');
    };
    const at = { left: box?.left ?? 0, top: (anchor !== null ? box?.bottom : box?.top) ?? 0 };
    this.closeMenu = openTerminalMenu(this.api, at, this.api.i18n.t('terminal.cmd.new_with_profile'), entries, { restoreFocus: anchor, width: 360, onClose });
    anchor?.classList.add('on');
    anchor?.setAttribute('aria-expanded', 'true');
  }

  /** *More*: every session as a row. */
  private moreTabs(anchor: HTMLElement): void {
    const active = this.tabs.activeTab;
    const views = this.tabs.tabs.map((tab) => tabView(this.api, this.tabs, tab, tab === active));
    openMoreMenu(this.api, anchor, views, (tabId) => this.activate(tabId));
  }

  private async split(direction: SplitDirection): Promise<void> {
    const from = this.tabs.focusedPane;
    const pane = from === null ? null : this.tabs.split(direction, { profileId: from.profileId, profileName: from.profileName, cwd: from.cwd, ...(from.here === true ? { here: true } : {}) });
    if (pane !== null) {
      await this.startPane(pane);
    }
  }

  private async startPane(pane: PaneState, runId?: string, command?: string): Promise<PaneSession> {
    this.body?.hideNotice();
    const session = new PaneSession(this.api, pane, this.router, {
      changed: () => this.render(),
      focused: (paneId) => {
        const tab = this.tabs.tabOf(paneId);
        if (tab !== null && tab.focused !== paneId) {
          this.tabs.focusPane(paneId);
          this.render();
        }
      },
      chord: (paneId, event) => this.chord(paneId, event),
      visible: () => !document.hidden && (this.body?.element.clientHeight ?? 0) > 0,
      startFolder: () => this.deps.startFolder(),
      opening: () => this.api.ui.setPanelMaximized(this.deps.widgetId, false),
    });
    this.sessions.set(pane.id, session);
    this.render();
    const owner = watchOwner(() => this.body?.element ?? null);
    await session.start(await (this.appearance ??= loadAppearance(this.api)), runId, command);
    owner.stop();
    if (this.tabs.focusedPane?.id === pane.id && !owner.wentOn()) {
      session.focus();
    }
    return session;
  }

  private chord(paneId: string, event: KeyboardEvent): boolean {
    const chord = panelChord(event);
    if (chord === null || chord.kind === 'new') {
      return false; // Ctrl+Shift+` is a command Drey keeps: the keybinding service runs it first.
    }
    this.tabs.focusPane(paneId);
    if (chord.kind === 'split') {
      void this.split(chord.direction);
    } else if (chord.kind === 'close-pane') {
      void this.closePane(paneId);
    } else {
      const moved = chord.kind === 'focus' ? this.tabs.moveFocus(chord.direction) : (this.tabs.cycle(chord.offset), true);
      if (moved) {
        this.render();
        this.focusActive();
      }
    }
    return true;
  }

  private activate(tabId: string): void {
    this.tabs.activate(tabId);
    this.render();
    this.focusActive();
  }

  private async closePane(paneId: string): Promise<void> {
    const session = this.sessions.get(paneId);
    if (session !== undefined && !(await askBeforeClosing(this.api, [session]))) {
      return;
    }
    session?.dispose();
    this.sessions.delete(paneId);
    this.tabs.closePane(paneId);
    this.render();
    this.focusActive();
  }

  private async closeTab(tabId: string): Promise<void> {
    const tab = this.tabs.tabs.find((candidate) => candidate.id === tabId);
    const sessions = tab === undefined ? [] : this.tabs.panesOf(tab).flatMap((pane) => this.sessions.get(pane.id) ?? []);
    if (!(await askBeforeClosing(this.api, sessions))) {
      return;
    }
    for (const pane of this.tabs.closeTab(tabId)) {
      this.sessions.get(pane.id)?.dispose();
      this.sessions.delete(pane.id);
    }
    this.render();
    this.focusActive();
  }

  private toggleMaximized(): void {
    const id = this.deps.widgetId;
    this.api.ui.setPanelMaximized(id, !this.api.ui.panelMaximized(id));
    this.render();
    this.focusActive();
  }

  private restoreSize(): boolean {
    const maximized = this.api.ui.panelMaximized(this.deps.widgetId);
    return maximized && (this.toggleMaximized(), true);
  }

  private focusActive(): void {
    const pane = this.tabs.focusedPane;
    if (pane !== null) {
      this.sessions.get(pane.id)?.focus();
    }
  }

  private setFocus(focused: boolean): void {
    this.hasFocus = focused;
    this.drawStatus();
  }

  /** Draws the header, the body and the status bar from the model, and keeps the layout. */
  private render(): void {
    const active = this.tabs.activeTab;
    this.header.update({
      tabs: this.tabs.tabs.map((tab) => tabView(this.api, this.tabs, tab, tab === active)),
      maximized: this.api.ui.panelMaximized(this.deps.widgetId),
      findable: this.sessions.get(this.tabs.focusedPane?.id ?? '')?.handle != null,
    });
    this.body?.draw(this.tabs, (id) => this.sessions.get(id));
    this.drawStatus();
    this.keeper.save(this.tabs);
    void this.layout.say(this.placed()).catch(() => undefined); // the next change tells it again
    requestAnimationFrame(() => {
      for (const pane of active === null ? [] : this.tabs.panesOf(active)) {
        this.sessions.get(pane.id)?.fit();
      }
    });
  }

  /** Profile · folder and the grid size, while a terminal of the panel has focus. */
  private drawStatus(): void {
    const pane = this.hasFocus ? this.tabs.focusedPane : null;
    this.status.show(pane, pane === null ? null : (this.sessions.get(pane.id)?.size ?? null));
  }
}
