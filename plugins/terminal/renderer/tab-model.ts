import { leaf, neighbourPane, paneIds, removePane, splitPane, type FocusDirection, type PaneNode, type SplitDirection } from './pane-tree';
import type { SavedPane } from './session-state';

/**
 * The Terminal panel's sessions (req-601b): tabs, each a tree
 * of panes, one pane focused per tab and one tab active. Pure state — no
 * DOM, no IPC; the panel draws it and the sessions fill in what the PTY
 * reports (title, busy, exit).
 */

export interface PaneState {
  readonly id: string;
  readonly profileId: string;
  readonly profileName: string;
  /** Where the shell starts; moves to the start folder once when main refuses the saved one (D-181). */
  cwd: string;
  /** The owner chose this very folder (*Open in terminal*): no other one takes its place. */
  readonly here?: true;
  /** The program's OSC title, null until it sets one. */
  title: string | null;
  /** The exit code once the session ended, else null. */
  exitCode: number | null;
  /** A program other than the shell is attached. */
  busy: boolean;
}

export interface TabState {
  readonly id: string;
  root: PaneNode;
  focused: string;
}

/** What a tab shows: the label and whether its focused pane has exited. */
export interface TabLabel {
  readonly text: string;
  readonly exitCode: number | null;
}

export type PaneSpec = Omit<PaneState, 'id' | 'title' | 'exitCode' | 'busy'>;

export class TerminalTabs {
  private readonly tabList: TabState[] = [];
  private readonly paneMap = new Map<string, PaneState>();
  private activeId: string | null = null;
  private counter = 0;

  constructor(private readonly newId: (prefix: string) => string = (prefix) => `${prefix}-${++this.counter}`) {}

  get tabs(): readonly TabState[] {
    return this.tabList;
  }

  get activeTab(): TabState | null {
    return this.tabList.find((tab) => tab.id === this.activeId) ?? null;
  }

  pane(id: string): PaneState | undefined {
    return this.paneMap.get(id);
  }

  /** The focused pane of the active tab. */
  get focusedPane(): PaneState | null {
    const tab = this.activeTab;
    return tab === null ? null : (this.paneMap.get(tab.focused) ?? null);
  }

  panesOf(tab: TabState): PaneState[] {
    return paneIds(tab.root).flatMap((id) => this.paneMap.get(id) ?? []);
  }

  tabOf(paneId: string): TabState | null {
    return this.tabList.find((tab) => paneIds(tab.root).includes(paneId)) ?? null;
  }

  /** A new tab with one pane, made the active tab. */
  addTab(spec: PaneSpec): PaneState {
    const pane = this.createPane(spec);
    const tab: TabState = { id: this.newId('tab'), root: leaf(pane.id), focused: pane.id };
    this.tabList.push(tab);
    this.activeId = tab.id;
    return pane;
  }

  /**
   * A tab rebuilt from a saved layout (restore, req-601c): new panes in the
   * same tree, the first one focused. Returns the panes, first to last.
   */
  restoreTab(saved: SavedPane, spec: (leaf: { profileId: string; cwd: string }) => PaneSpec): PaneState[] {
    const panes: PaneState[] = [];
    const build = (node: SavedPane): PaneNode => {
      if (node.kind === 'leaf') {
        const pane = this.createPane(spec(node));
        panes.push(pane);
        return leaf(pane.id);
      }
      return { kind: 'split', direction: node.direction, ratio: node.ratio, first: build(node.first), second: build(node.second) };
    };
    const root = build(saved);
    const tab: TabState = { id: this.newId('tab'), root, focused: panes[0]!.id };
    this.tabList.push(tab);
    this.activeId = tab.id;
    return panes;
  }

  /** Splits the active tab's focused pane; the new pane takes focus. Null without a tab. */
  split(direction: SplitDirection, spec: PaneSpec): PaneState | null {
    const tab = this.activeTab;
    if (tab === null) {
      return null;
    }
    const pane = this.createPane(spec);
    tab.root = splitPane(tab.root, tab.focused, direction, pane.id);
    tab.focused = pane.id;
    return pane;
  }

  /** Removes a pane; a tab whose last pane went is removed too. Returns whether the tab went. */
  closePane(paneId: string): boolean {
    const tab = this.tabOf(paneId);
    this.paneMap.delete(paneId);
    if (tab === null) {
      return false;
    }
    const root = removePane(tab.root, paneId);
    if (root === null) {
      this.dropTab(tab);
      return true;
    }
    const before = paneIds(tab.root);
    tab.root = root;
    if (tab.focused === paneId) {
      const left = paneIds(root);
      const index = Math.min(before.indexOf(paneId), left.length - 1);
      tab.focused = left[Math.max(0, index)]!;
    }
    return false;
  }

  /** Removes a tab and its panes; returns the panes that went. */
  closeTab(tabId: string): PaneState[] {
    const tab = this.tabList.find((candidate) => candidate.id === tabId);
    if (tab === undefined) {
      return [];
    }
    const panes = this.panesOf(tab);
    for (const pane of panes) {
      this.paneMap.delete(pane.id);
    }
    this.dropTab(tab);
    return panes;
  }

  activate(tabId: string): void {
    if (this.tabList.some((tab) => tab.id === tabId)) {
      this.activeId = tabId;
    }
  }

  /** The next (`+1`) or previous (`-1`) tab, wrapping. */
  cycle(offset: number): void {
    const count = this.tabList.length;
    if (count === 0) {
      return;
    }
    const index = this.tabList.findIndex((tab) => tab.id === this.activeId);
    this.activeId = this.tabList[(((index + offset) % count) + count) % count]!.id;
  }

  focusPane(paneId: string): void {
    const tab = this.tabOf(paneId);
    if (tab !== null) {
      tab.focused = paneId;
      this.activeId = tab.id;
    }
  }

  /** `Alt+arrow`: focus the neighbour in that direction; false at the edge. */
  moveFocus(direction: FocusDirection): boolean {
    const tab = this.activeTab;
    if (tab === null) {
      return false;
    }
    const next = neighbourPane(tab.root, tab.focused, direction);
    if (next === null) {
      return false;
    }
    tab.focused = next;
    return true;
  }

  /** The program's title, else the profile name, of the tab's focused pane. */
  label(tab: TabState): TabLabel {
    const pane = this.paneMap.get(tab.focused);
    if (pane === undefined) {
      return { text: '', exitCode: null };
    }
    return { text: pane.title !== null && pane.title !== '' ? pane.title : pane.profileName, exitCode: pane.exitCode };
  }

  /** True while a program other than the shell runs in one of the tab's panes. */
  busy(tab: TabState): boolean {
    return this.panesOf(tab).some((pane) => pane.busy && pane.exitCode === null);
  }

  private createPane(spec: PaneSpec): PaneState {
    const pane: PaneState = { ...spec, id: this.newId('pane'), title: null, exitCode: null, busy: false };
    this.paneMap.set(pane.id, pane);
    return pane;
  }

  private dropTab(tab: TabState): void {
    const index = this.tabList.indexOf(tab);
    this.tabList.splice(index, 1);
    if (this.activeId === tab.id) {
      const next = this.tabList[Math.min(index, this.tabList.length - 1)];
      this.activeId = next?.id ?? null;
    }
  }
}
