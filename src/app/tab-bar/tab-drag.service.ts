import { Injectable, computed, inject, signal } from '@angular/core';
import {
  endDragChrome,
  hitTestUnderPointer,
  moveDragChrome,
  setDragCursor,
  startDragChrome,
} from '../dnd';
import { PagerService, PaneService, type AreaPager } from '../panes';

/** Where a dragged tab would land: a pane, an insertion index, and whether the pointer is on a strip, a body or the band. */
export interface TabDropTarget {
  /** The docked pane dropped on; for the band the drawn area whose row it is. */
  readonly paneId: string;
  readonly index: number;
  /**
   * `'strip'` = over a docked editor's tab row (precise slot); `'body'` = over a docked editor's area (append);
   * `'band'` = over the document area's bar (req-766): `index` is the place on the band, before that entry.
   */
  readonly kind: 'strip' | 'body' | 'band';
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
 * strip (precise index), anywhere in a pane's body (appended), or a
 * place on the band in the document area's bar (req-766). For a tab of the
 * band the columns are no target: a drag onto them means nothing. Over anything else `dropTarget` is `null`, the cursor is
 * `no-drop`, and a release moves nothing. The move commits **once**, on
 * `mouseup` -- `PaneService.moveInBand` along the band, else
 * `PaneService.moveToPane`. ESC or the window losing focus cancels.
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

  /** Sets `dropTarget` from what is under the pointer (a tab strip, a pane body, or nothing). */
  private resolveDropTarget(clientX: number, clientY: number): void {
    const el = hitTestUnderPointer(clientX, clientY);

    const band = el?.closest('[data-tabstrip-band]');
    if (band) {
      const area = this.areaOfBar(band);
      const from = area.band().indexOf(this.dragging()?.fromPaneId ?? '');
      if (from < 0 && this.panes.areaOf(this.dragging()?.fromPaneId ?? '') !== null) {
        // The row of another area: a tab stays in its own.
        this.dropTarget.set(null);
        setDragCursor('no-drop');
        return;
      }
      const tabs = Array.from(band.querySelectorAll<HTMLElement>('.tab[data-band-index]'));
      let index = tabs.length;
      for (const tab of tabs) {
        const rect = tab.getBoundingClientRect();
        if (clientX < rect.left + rect.width / 2) {
          index = Number(tab.dataset['bandIndex']);
          break;
        }
      }
      if (from >= 0) {
        const own = area.ownPlaces(from);
        index = Math.max(own.first, Math.min(own.last + 1, index));
      }
      this.dropTarget.set({ paneId: area.id, index, kind: 'band' });
      setDragCursor('grabbing');
      return;
    }

    const strip = el?.closest('[data-tabstrip-pane]');
    if (strip) {
      const paneId = strip.getAttribute('data-tabstrip-pane')!;
      const tabs = Array.from(strip.querySelectorAll<HTMLElement>('.tab'));
      let index = tabs.length;
      for (let i = 0; i < tabs.length; i++) {
        const rect = tabs[i].getBoundingClientRect();
        if (clientX < rect.left + rect.width / 2) {
          index = i;
          break;
        }
      }
      this.dropTarget.set({ paneId, index, kind: 'strip' });
      setDragCursor('grabbing');
      return;
    }

    const leaf = el?.closest('[data-pane-id]');
    const leafPane = leaf?.getAttribute('data-pane-id') ?? null;
    // A band tab dropped onto a column means nothing (§ 10.4); a docked editor's tab enters the band after that column.
    const fromBand = this.panes.areaOf(this.dragging()?.fromPaneId ?? '') !== null;
    if (leafPane !== null && !(fromBand && this.panes.regionOf(leafPane) === 'center')) {
      const paneId = leafPane;
      this.dropTarget.set({
        paneId,
        index: this.panes.pane(paneId)?.tabs.length ?? 0,
        kind: 'body',
      });
      setDragCursor('grabbing');
      return;
    }

    this.dropTarget.set(null);
    setDragCursor('no-drop');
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
    if (drop?.kind === 'band') {
      this.dropOnBand(press.path, press.paneId, drop);
    } else if (drop) {
      this.panes.moveToPane(press.path, drop.paneId, drop.index);
    }
  };

  /** The drawn area whose tab row `bar` is. */
  private areaOfBar(bar: Element): AreaPager {
    const id = bar.getAttribute('data-tabstrip-band');
    return this.pager.areas().find((area) => area.id === id) ?? this.pager.current();
  }

  /**
   * A release on a band bar at place `index`: an entry moves along its own area (the active one stays in the
   * middle, so its neighbours change); a docked editor's tab enters the area that stands there.
   */
  private dropOnBand(path: string, fromPaneId: string, { paneId: rowId, index }: TabDropTarget): void {
    const row = this.pager.pager(rowId).band();
    const own = this.panes.areaOf(fromPaneId);
    if (own !== null) {
      const from = own.band.indexOf(fromPaneId);
      const place = index - row.indexOf(own.band[0]);
      const to = place > from ? place - 1 : place;
      if (to !== from) {
        this.panes.moveInBand(from, Math.min(to, own.band.length - 1), own.id);
      }
      return;
    }
    this.panes.moveToPane(path, row[Math.max(0, index - 1)], 0);
    const paneId = this.panes.paneIdFor(path) ?? '';
    const entered = this.panes.areaOf(paneId)?.band.indexOf(paneId) ?? -1;
    if (index === 0 && entered > 0) {
      this.panes.moveInBand(entered, 0);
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
