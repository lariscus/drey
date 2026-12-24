import { Injectable, computed, effect, inject, signal } from '@angular/core';
import {
  endDragChrome,
  hitTestUnderPointer,
  moveDragChrome,
  setDragCursor,
  startDragChrome,
} from '../dnd';
import { PagerService, PaneService, type AreaPager, type AreaSide } from '../panes';
import { LayoutGestureService } from '../services/layout-gesture.service';

/** Where a dragged tab would land. */
export interface TabDropTarget {
  /** The docked pane or the column dropped on; for `band`, `area` and `edge` the drawn area. */
  readonly paneId: string;
  readonly index: number;
  /**
   * `'strip'` = over a docked editor's tab row (precise slot); `'body'` = over the editor itself (append);
   * `'band'` = over the tab row of an area: `index` is the place in the row, before that entry; `'area'` = over the
   * middle of another area: into its row; `'edge'` = over an edge of an area that has room for one more there: `side`.
   */
  readonly kind: 'strip' | 'body' | 'band' | 'area' | 'edge';
  readonly side?: AreaSide;
}

/** The pointer while a tab is dragged. */
export interface DragPointer {
  readonly x: number;
  readonly y: number;
}

interface TabPress {
  readonly paneId: string;
  readonly path: string;
  readonly name: string;
  readonly dirty: boolean;
  readonly startX: number;
  readonly startY: number;
  promoted: boolean;
  /** What a release without a drag does; absent: the tab is activated. */
  readonly onPlainClick?: () => void;
}

const DRAG_THRESHOLD_PX = 4;
/** The part of an area's height, and of the width of one of its columns, that is its edge: the middle of a column never is. */
const EDGE_PART = 1 / 4;

function escapeHtml(value: string): string {
  return value.replace(
    /[&<>"]/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c,
  );
}

/**
 * Owns the editor tab drag gesture, the same way `DockService` owns the
 * dock panel header drag: `TabBar` just reports a `mousedown` on a tab and
 * renders from the signals here.
 *
 * Real drag-and-drop semantics: a press is a plain click until
 * the pointer clears {@link DRAG_THRESHOLD_PX}; once promoted the source
 * tab stays put, a `.tab-drag-ghost` chip follows the cursor, and
 * `dropTarget` tracks where a release would land -- a docked pane's tab
 * strip (precise index), anywhere in a pane's body (appended), a place in the
 * tab row of an area, the middle of another area (into its row), or an edge of
 * an area, which divides there (ADR-0156). The middle of its own area is no
 * target, nor is an edge without room. Over anything else `dropTarget` is
 * `null`, the cursor is `no-drop`, and a release moves nothing. The move
 * commits **once**, on `mouseup`; until then nothing in the layout moves. ESC
 * or the window losing focus cancels.
 */
@Injectable({ providedIn: 'root' })
export class TabDragService {
  private readonly panes = inject(PaneService);
  private readonly pager = inject(PagerService);

  /** The tab being dragged once the press promotes, else `null`. */
  readonly dragging = signal<{
    path: string;
    fromPaneId: string;
    name: string;
    dirty: boolean;
  } | null>(null);
  /** Where a release right now would drop the tab; `null` = invalid target (`no-drop`). */
  readonly dropTarget = signal<TabDropTarget | null>(null);
  /** True while a tab is mid-drag -- panes use it to show a drop-target wash. */
  readonly dragActive = computed(() => this.dragging() !== null);
  /** The pointer while a drag runs, else `null` -- the band bar pulls its strip along when it is held at a cut. */
  readonly pointer = signal<DragPointer | null>(null);

  private press: TabPress | null = null;

  constructor() {
    // A browser tab's page lies over the window and would take the pointer.
    const gesture = inject(LayoutGestureService);
    effect(() => gesture.set('tab', this.dragActive()));
    if (typeof window !== 'undefined') {
      window.addEventListener('blur', this.onBlur);
    }
  }

  /**
   * `mousedown` on a tab. A release before the pointer moves
   * `DRAG_THRESHOLD_PX` activates the tab -- or does what `plainClick` says,
   * where the caller passes it (the band bar's open card has nothing to
   * activate, D-193); moving past it promotes to a drag.
   */
  beginPress(
    paneId: string,
    path: string,
    name: string,
    dirty: boolean,
    event: MouseEvent,
    plainClick?: () => void,
  ): void {
    if (event.button !== 0) {
      return;
    }
    event.preventDefault();
    this.press = {
      paneId,
      path,
      name,
      dirty,
      startX: event.clientX,
      startY: event.clientY,
      promoted: false,
      onPlainClick: plainClick,
    };
    window.addEventListener('mousemove', this.onMove);
    window.addEventListener('mouseup', this.onUp);
  }

  private readonly onMove = (event: MouseEvent): void => {
    const press = this.press;
    if (!press) {
      return;
    }
    if (!press.promoted) {
      if (Math.hypot(event.clientX - press.startX, event.clientY - press.startY) < DRAG_THRESHOLD_PX) {
        return;
      }
      press.promoted = true;
      this.dragging.set({
        path: press.path,
        fromPaneId: press.paneId,
        name: press.name,
        dirty: press.dirty,
      });
      startDragChrome({
        ghostClass: 'tab-drag-ghost',
        ghostHtml:
          `<span class="label">${escapeHtml(press.name)}</span>` +
          (press.dirty ? '<span class="dirty"></span>' : ''),
      });
      window.addEventListener('keydown', this.onKeydown, true);
    }

    moveDragChrome(event.clientX, event.clientY);
    this.pointer.set({ x: event.clientX, y: event.clientY });
    this.resolveDropTarget(event.clientX, event.clientY);
  };

  /** The tabs under a still pointer moved (the band bar scrolled its strip): the drop target is read again. */
  refresh(): void {
    const at = this.pointer();
    if (at !== null && this.press?.promoted) {
      this.resolveDropTarget(at.x, at.y);
    }
  }

  /** Sets `dropTarget` from what is under the pointer. */
  private resolveDropTarget(clientX: number, clientY: number): void {
    const target = this.targetAt(hitTestUnderPointer(clientX, clientY), clientX, clientY);
    this.dropTarget.set(target);
    setDragCursor(target === null ? 'no-drop' : 'grabbing');
  }

  private targetAt(el: Element | null, x: number, y: number): TabDropTarget | null {
    const from = this.dragging()?.fromPaneId ?? '';
    const band = el?.closest('[data-tabstrip-band]');
    if (band) {
      return this.placeInRow(band, from, x);
    }
    const strip = el?.closest('[data-tabstrip-pane]');
    if (strip) {
      const tabs = Array.from(strip.querySelectorAll<HTMLElement>('.tab'));
      const before = tabs.findIndex((tab) => isBefore(x, tab));
      return { paneId: strip.getAttribute('data-tabstrip-pane')!, index: before < 0 ? tabs.length : before, kind: 'strip' };
    }
    const leaf = el?.closest('[data-pane-id]')?.getAttribute('data-pane-id') ?? null;
    const area = el?.closest('[data-drop-area]');
    const id = area?.getAttribute('data-drop-area') ?? '';
    const side = area ? edgeAt(area.getBoundingClientRect(), this.pager.pager(id).count(), x, y) : null;
    const isEmpty = leaf !== null && this.panes.pane(leaf)?.tabs.length === 0;
    if (side !== null && !isEmpty) {
      return this.pager.canStandAt(from, id, side) ? { paneId: id, index: 0, kind: 'edge', side } : null;
    }
    if (this.panes.areaOf(from) !== null && (leaf === null || this.panes.regionOf(leaf) === 'center')) {
      return !area || this.pager.pager(id).band().includes(from) ? null : { paneId: id, index: 0, kind: 'area' };
    }
    // A docked editor's tab enters the band after that column.
    return leaf === null ? null : { paneId: leaf, index: this.panes.pane(leaf)?.tabs.length ?? 0, kind: 'body' };
  }

  /** The place in the tab row `bar`; a tab of the row stays among those of its own area. */
  private placeInRow(bar: Element, fromPaneId: string, x: number): TabDropTarget {
    const area = this.areaOfBar(bar);
    const tabs = Array.from(bar.querySelectorAll<HTMLElement>('.tab[data-band-index]'));
    const before = tabs.find((tab) => isBefore(x, tab));
    const index = before === undefined ? tabs.length : Number(before.dataset['bandIndex']);
    const from = area.band().indexOf(fromPaneId);
    if (from < 0) {
      return { paneId: area.id, index, kind: 'band' };
    }
    const own = area.ownPlaces(from);
    return { paneId: area.id, index: Math.max(own.first, Math.min(own.last + 1, index)), kind: 'band' };
  }

  private readonly onUp = (): void => {
    const press = this.press;
    const drop = this.dropTarget();
    const promoted = press?.promoted ?? false;
    this.teardown();

    if (!press) {
      return;
    }
    if (!promoted) {
      // A plain click: activate the tab (the component has no `(click)`), or what the caller put in its place.
      if (press.onPlainClick) {
        press.onPlainClick();
      } else {
        this.panes.show(press.paneId, press.path);
      }
      return;
    }
    if (drop) {
      this.dropOn(press, drop);
    }
  };

  /** The drawn area whose tab row `bar` is. */
  private areaOfBar(bar: Element): AreaPager {
    const id = bar.getAttribute('data-tabstrip-band');
    return this.pager.areas().find((area) => area.id === id) ?? this.pager.current();
  }

  private dropOn({ path, paneId }: TabPress, { kind, paneId: to, index, side }: TabDropTarget): void {
    if (kind === 'edge' && side !== undefined) {
      this.panes.moveTabTo(path, { area: to, side });
    } else if (kind === 'area') {
      this.pager.moveIntoArea(path, to);
    } else if (kind === 'band') {
      this.dropOnBand(path, paneId, this.pager.pager(to).band(), index);
    } else {
      this.panes.moveToPane(path, to, index);
    }
  }

  /** A release on the tab row `row` at place `index`: along its own area, else into the area that stands there. */
  private dropOnBand(path: string, fromPaneId: string, row: readonly string[], index: number): void {
    const area = this.panes.areaOf(row.includes(fromPaneId) ? fromPaneId : row[Math.max(0, index - 1)]);
    if (area !== null) {
      this.panes.moveTabTo(path, { area: area.id, index: index - row.indexOf(area.band[0]) });
    }
  }

  private readonly onKeydown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.teardown();
    }
  };

  private readonly onBlur = (): void => {
    if (this.press) {
      this.teardown();
    }
  };

  /** Removes the listeners, the drag chrome and the signals -- no move. */
  private teardown(): void {
    window.removeEventListener('mousemove', this.onMove);
    window.removeEventListener('mouseup', this.onUp);
    window.removeEventListener('keydown', this.onKeydown, true);
    endDragChrome();
    this.dragging.set(null);
    this.dropTarget.set(null);
    this.pointer.set(null);
    this.press = null;
  }
}

/** Whether a drop at `x` lands before `tab`: left of its middle. */
function isBefore(x: number, tab: HTMLElement): boolean {
  const { left, width } = tab.getBoundingClientRect();
  return x < left + width / 2;
}

/** The edge of `box`, which has `columns` columns, the point is nearest to, in parts of its height and of a column's width; `null` in its middle. */
function edgeAt(box: DOMRect, columns: number, x: number, y: number): AreaSide | null {
  const across = ((x - box.left) / box.width) * columns;
  const along = (y - box.top) / box.height;
  const edges: readonly (readonly [AreaSide, number])[] = [['left', across], ['right', columns - across], ['up', along], ['down', 1 - along]];
  const [side, part] = edges.reduce((near, edge) => (edge[1] < near[1] ? edge : near));
  return part < EDGE_PART ? side : null;
}
