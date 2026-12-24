import {
  ChangeDetectionStrategy,
  Component,
  DOCUMENT,
  DestroyRef,
  ElementRef,
  HostListener,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  untracked,
} from '@angular/core';
import { I18nPipe } from '../../i18n';
import { EditorService } from '../../services/editor.service';
import { TabDragService } from '../../tab-bar/tab-drag.service';
import { landingBox, type AreaLine } from '../drawn-areas';
import { PaneService } from '../pane.service';
import { PagerService } from './pager.service';
import { PanePager } from './pane-pager';
import { Seam } from './seam';
import type { SeamLine } from './seam-line';

/**
 * The document area (ADR-0156): the areas in columns, each a `PanePager`, with a line between two that he can drag. It
 * reports its size to `PagerService`, which decides which areas stand for themselves and how large each is.
 */
@Component({
  selector: 'app-area-row',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [I18nPipe, PanePager, Seam],
  templateUrl: './area-row.html',
  styleUrl: './area-row.css',
})
export class AreaRow {
  /** No dock and no status line bounds the document area on this side: the writing frame stays inside it. */
  readonly openLeft = input(false);
  readonly openRight = input(false);
  readonly openBottom = input(false);

  protected readonly pager = inject(PagerService);
  private readonly panes = inject(PaneService);
  private readonly editor = inject(EditorService);
  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  /** For each column the line right of it, and those under its areas. */
  protected readonly lines = computed(() =>
    this.pager.columns().map(({ areas }, column) => ({
      right: this.lineOf({ column, below: null }),
      under: areas.map((_, below) => this.lineOf({ column, below })),
    })),
  );

  private readonly tabDrag = inject(TabDragService);
  /** The room a dragged tab takes when it is let go now, over an edge or the middle of an area. */
  protected readonly landing = computed(() => {
    const target = this.tabDrag.dropTarget();
    return target?.kind === 'edge' || target?.kind === 'area' ? landingBox(this.pager.columns(), target.paneId, target.side ?? null) : null;
  });

  constructor() {
    const before = this.pager.lines.asked().times;
    effect(() => {
      const { times, axis } = this.pager.lines.asked();
      if (times > before) {
        const seam = untracked(() => this.pager.lines.meant(axis));
        this.host.querySelectorAll<HTMLElement>('.seam')[seam]?.focus({ preventScroll: true });
      }
    });
    this.keepScrollWhenDocumentsMove();
    this.keepKeysWhenAreasJoin();
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      const report = (): void => {
        this.pager.setAreaWidth(this.host.clientWidth);
        this.pager.setAreaHeight(this.host.clientHeight);
      };
      report();
      if (typeof ResizeObserver === 'undefined') {
        return;
      }
      const observer = new ResizeObserver(report);
      observer.observe(this.host);
      destroyRef.onDestroy(() => observer.disconnect());
    });
  }

  private lineOf(line: AreaLine): SeamLine {
    const lines = this.pager.lines;
    return { value: () => lines.value(line), hold: () => lines.hold(line), even: () => lines.even(line) };
  }

  /**
   * A document that stands in another column or area next gets another editor there: the texts on the screen keep their
   * scroll position. The effect runs before the areas are drawn.
   */
  private keepScrollWhenDocumentsMove(): void {
    const shown = computed(() => this.pager.areas().map((area) => `${area.id}:${area.slots().join()}`).join('|'));
    effect(() => {
      shown();
      untracked(() => this.editor.recordViewports());
    });
  }

  /**
   * Areas that join or come back with the window's size are drawn anew: an editor in them loses the keyboard, or takes
   * it from a panel when it is mounted. What had it before has it again. The effect runs before the areas are drawn.
   */
  private keepKeysWhenAreasJoin(): void {
    let stored = '';
    let drawn = '';
    effect(() => {
      const before = { stored, drawn };
      stored = this.panes.areas().map(({ id }) => id).join();
      drawn = this.pager.drawn().map(({ id }) => id).join();
      if (before.drawn === drawn || before.stored !== stored) {
        return;
      }
      const active = this.document.activeElement;
      const paneId = this.host.contains(active) ? untracked(this.panes.focusedId) : null;
      afterNextRender(
        () => {
          const text = paneId === null ? active : this.host.querySelector(`[data-pane-id="${CSS.escape(paneId)}"] .cm-content`);
          if (text instanceof HTMLElement && text !== this.document.body) {
            text.focus({ preventScroll: true });
          }
        },
        { injector: this.injector },
      );
    });
  }

  /**
   * A click into a document that lives in an iframe (the draw.io editor) reaches the document around it as no
   * `mousedown` and no focus event: the window only loses its focus, and from that moment on the iframe is the
   * document's active element (D-193). The pane around that iframe takes the focus then, as a pane takes it on a
   * `mousedown`. A window that loses its focus to another program leaves the active element what it was -- an
   * editor's, a field's -- and nothing moves for those.
   */
  @HostListener('window:blur')
  protected onWindowBlur(): void {
    const active = this.document.activeElement;
    if (!(active instanceof HTMLIFrameElement)) {
      return;
    }
    const paneId = active.closest('app-pane-leaf')?.getAttribute('data-pane-id');
    if (paneId !== null && paneId !== undefined) {
      this.panes.focus(paneId);
    }
  }
}
