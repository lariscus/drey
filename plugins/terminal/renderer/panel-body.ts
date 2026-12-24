import { buildPaneLayout } from './pane-layout';
import type { TabState, TerminalTabs } from './tab-model';

/** What the body needs of a pane's session. */
export interface PaneView {
  readonly element: HTMLElement;
  setDimmed(dimmed: boolean): void;
}

/**
 * The Terminal panel's body (req-601b): one element per tab, hidden while
 * another tab is active, so a background session keeps its screen and its
 * WebGL context. A tab's pane tree is rebuilt only when it changed, so a
 * focused terminal is never moved; the unfocused pane of a split is dimmed.
 */
export class PanelBody {
  readonly element: HTMLElement;
  private readonly tabBodies = new Map<string, HTMLElement>();
  private readonly drawnRoots = new Map<string, TabState['root']>();
  private notice: HTMLElement | null = null;

  constructor() {
    this.element = document.createElement('div');
    this.element.className = 'term-body';
  }

  draw(tabs: TerminalTabs, pane: (id: string) => PaneView | undefined): void {
    for (const [id, element] of this.tabBodies) {
      if (!tabs.tabs.some((tab) => tab.id === id)) {
        element.remove();
        this.tabBodies.delete(id);
        this.drawnRoots.delete(id);
      }
    }
    const active = tabs.activeTab;
    for (const tab of tabs.tabs) {
      const element = this.tabBody(tab.id);
      element.hidden = tab !== active;
      if (this.drawnRoots.get(tab.id) !== tab.root || element.childElementCount === 0) {
        element.replaceChildren(buildPaneLayout(tab.root, (id) => pane(id)?.element));
        this.drawnRoots.set(tab.id, tab.root);
      }
      const panes = tabs.panesOf(tab);
      for (const each of panes) {
        pane(each.id)?.setDimmed(panes.length > 1 && each.id !== tab.focused);
      }
    }
  }

  /** A notice in place of the panes (no vault open). */
  showNotice(notice: HTMLElement): void {
    this.hideNotice();
    this.notice = notice;
    this.element.append(notice);
  }

  hideNotice(): void {
    this.notice?.remove();
    this.notice = null;
  }

  clear(): void {
    this.tabBodies.clear();
    this.drawnRoots.clear();
    this.element.replaceChildren();
  }

  private tabBody(tabId: string): HTMLElement {
    let element = this.tabBodies.get(tabId);
    if (element === undefined) {
      element = document.createElement('div');
      element.className = 'term-tab-body';
      element.setAttribute('role', 'tabpanel');
      this.element.append(element);
      this.tabBodies.set(tabId, element);
    }
    return element;
  }
}
