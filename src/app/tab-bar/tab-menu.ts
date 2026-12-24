import { ChangeDetectionStrategy, Component, HostListener, computed, inject, input, output } from '@angular/core';
import { EditorService } from '../services/editor.service';
import { HistoryService } from '../history';
import { KeybindingService } from '../keybindings';
import { DIVIDE_REASONS, PagerService, PaneService, TAB_MOVES, type AreaSide, type PaneRegion } from '../panes';
import { I18nPipe } from '../i18n';
import { OverlayGuardDirective } from '../services/overlay-guard.directive';
import { ViewService, type ViewDef } from '../views';
import { pinnableTab } from './tab-face';

/** The tab menu's width: the longest row with its keys stays on one line. */
const TAB_MENU_WIDTH = 320;

/** Where the menu opens and for which tab: the pane is the tab's own (a band entry, or a docked editor). */
export interface TabMenuAt {
  readonly x: number;
  readonly y: number;
  readonly path: string;
  readonly paneId: string;
}

/** Places the menu at the pointer, kept inside the window (rows of 30 px). */
export function tabMenuAt(event: MouseEvent, path: string, paneId: string, views: number): TabMenuAt {
  // The fixed rows (Close tab, two that divide, up to four that move, the dock moves, pin, export, history, close others / all) plus the view list, a Go to per other view and the separators.
  const rows = 14 + (views > 1 ? views * 2 : 0);
  return {
    x: Math.max(8, Math.min(event.clientX, window.innerWidth - TAB_MENU_WIDTH - 8)),
    y: Math.max(8, Math.min(event.clientY, window.innerHeight - rows * 30 - 60)),
    path,
    paneId,
  };
}

/**
 * A tab's right-click menu (board 7i): the views inline, Go to, then the tab's rows. A tab of the band
 * (the document area, req-763) offers *Divide right* and the other areas (ADR-0156), the dock moves, pin, export, history and closing;
 * *Close others* and *Close all* act on its area. A
 * docked editor's tab offers the other docks and the way back to the document area, scoped to its pane.
 */
@Component({
  selector: 'app-tab-menu',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [I18nPipe, OverlayGuardDirective],
  templateUrl: './tab-menu.html',
  styleUrl: './tab-menu.css',
})
export class TabMenu {
  protected readonly editor = inject(EditorService);
  protected readonly panes = inject(PaneService);
  protected readonly pager = inject(PagerService);
  protected readonly history = inject(HistoryService);
  protected readonly keys = inject(KeybindingService);
  protected readonly views = inject(ViewService);

  protected readonly reasons = DIVIDE_REASONS;
  protected readonly divisions = [
    { to: 'right', label: 'pager.divide_right', command: 'pager.divideRight' },
    { to: 'down', label: 'pager.divide_down', command: 'pager.divideDown' },
  ] as const;

  readonly at = input.required<TabMenuAt>();
  /** The sides the tab can move to now, without the two where nothing stands yet: *Divide right* and *Divide down* go there. */
  protected readonly moves = computed(() => {
    const { paneId } = this.at();
    return TAB_MOVES.filter(({ to }) => this.pager.besideOf(paneId, to) !== null || ((to === 'left' || to === 'up') && this.pager.moveReason(to, paneId) === null));
  });
  readonly closed = output<void>();

  /** The tab's region -- drives the dock-move entries. */
  protected readonly region = computed<PaneRegion | null>(() => this.panes.regionOf(this.at().paneId));
  /** True while the tab's pane lives in a dock's editor band. */
  protected readonly docked = computed(() => {
    const r = this.region();
    return r !== null && r !== 'center';
  });

  @HostListener('document:keydown.escape')
  protected close(): void {
    this.closed.emit();
  }

  /** The other views with their position (their `Ctrl+n`): each row reaches that view, board 7i. */
  protected otherViewsOf(): Array<{ view: ViewDef; index: number }> {
    return this.views
      .views()
      .map((view, index) => ({ view, index }))
      .filter((v) => v.view.id !== this.views.activeId());
  }

  /** "Go to the <view> view": switches there and brings the tab forward when that view shows it. */
  protected goToView(path: string, viewId: string): void {
    const shownThere = this.views.viewsOfTab(path).includes(viewId);
    this.close();
    this.views.switchTo(viewId);
    if (shownThere) {
      this.editor.activate(path);
    }
  }

  /** True when the tab is shown in view `viewId` (a tab can belong to several). */
  protected inView(path: string, viewId: string): boolean {
    return this.views.viewsOfTab(path).includes(viewId);
  }

  /** "Show this tab in": ticks / unticks a view; the last tick stays (that is Close). */
  protected toggleView(path: string, viewId: string): void {
    this.close();
    this.views.toggleTabIn(path, viewId);
  }

  protected pinnable(path: string): boolean {
    return pinnableTab(this.editor, path);
  }

  protected togglePin(path: string): void {
    this.close();
    this.editor.togglePin(path);
  }

  protected closeTab(path: string): void {
    this.close();
    void this.editor.closeTab(path);
  }

  protected exportPdf(path: string): void {
    this.close();
    void this.editor.exportPdf(path);
  }

  /** "File history…" (ADR-0060). */
  protected showHistory(path: string): void {
    this.close();
    void this.history.show(path);
  }

  protected divide(to: 'right' | 'down'): void {
    this.close();
    if (to === 'right') {
      this.pager.divideRight(this.at().paneId);
    } else {
      this.pager.divideDown(this.at().paneId);
    }
  }

  protected moveTo(to: AreaSide): void {
    this.close();
    this.pager.moveTab(to, this.at().paneId);
  }

  /** Moves the tab's pane into a dock's editor band. */
  protected moveToDock(side: 'left' | 'right' | 'bottom'): void {
    this.close();
    this.panes.detachToDock(this.at().paneId, side);
  }

  /** Moves a docked pane back to the document area. */
  protected backToCenter(): void {
    this.close();
    this.panes.reattachToCenter(this.at().paneId);
  }

  /** *Close others*: every other document of the area, in a dock the pane's other tabs. */
  protected closeOthers(path: string): void {
    this.close();
    void this.closeEach(this.keysHere().filter((key) => key !== path));
  }

  /** *Close all*: every document of the area, or every tab of the docked pane. */
  protected closeAll(): void {
    this.close();
    void this.closeEach(this.keysHere());
  }

  /** The documents the menu's closing rows act on, snapshotted first since each close changes them. */
  private keysHere(): string[] {
    const paneId = this.at().paneId;
    if (this.docked()) {
      return [...(this.panes.pane(paneId)?.tabs ?? [])];
    }
    return (this.panes.areaOf(paneId)?.band ?? []).flatMap((id) => this.panes.pane(id)?.tabs ?? []);
  }

  /** One at a time, so a dirty document raises its own prompt; a cancel there leaves it open. */
  private async closeEach(keys: readonly string[]): Promise<void> {
    for (const key of keys) {
      await this.editor.closeTab(key);
    }
  }
}
