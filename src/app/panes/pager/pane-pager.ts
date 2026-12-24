import {
  ChangeDetectionStrategy,
  Component,
  DOCUMENT,
  DestroyRef,
  ElementRef,
  HostListener,
  Injector,
  afterNextRender,
  afterRenderEffect,
  effect,
  inject,
  untracked,
  viewChild,
} from '@angular/core';
import { I18nPipe } from '../../i18n';
import { LayoutGestureService } from '../../services/layout-gesture.service';
import { followPointer } from '../../services/pointer-gesture';
import { BandBar } from '../../tab-bar/band-bar';
import { PaneService } from '../pane.service';
import { PaneLeaf } from '../pane-leaf';
import { PagerService } from './pager.service';
import { holdText } from './text-hold';

/** How far an arrow key moves the line between two columns. */
const KEY_STEP_PX = 24;

/**
 * The document area (req-763): the tab bar drawn as the band (`BandBar`,
 * req-766), and under it the slots of the aperture side by side, with a line between two that he can drag.
 * A slot shows a band pane (`PaneLeaf`); a slot past an end of the band is the chrome, empty (req-767). It
 * reports its width to `PagerService`, which decides how many slots fit and how wide each is; it holds no layout of its own.
 */
@Component({
  selector: 'app-pane-pager',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [BandBar, I18nPipe, PaneLeaf],
  templateUrl: './pane-pager.html',
  styleUrls: ['../../dock/divider.css', './pane-pager.css'],
})
export class PanePager {
  protected readonly pager = inject(PagerService);
  private readonly panes = inject(PaneService);
  private readonly document = inject(DOCUMENT);
  private readonly area = viewChild.required<ElementRef<HTMLElement>>('area');

  private readonly gesture = inject(LayoutGestureService);
  private readonly injector = inject(Injector);
  /** Puts the texts back where they stood, after every change of a width by hand. */
  private keepText: (() => void) | null = null;
  /** What had the keyboard before a line got it. */
  private beforeSeam: HTMLElement | null = null;

  constructor() {
    const destroyRef = inject(DestroyRef);
    afterRenderEffect(() => {
      this.pager.widths();
      this.keepText?.();
    });
    const asked = this.pager.seamAsked();
    effect(() => {
      if (this.pager.seamAsked() > asked) {
        untracked(() => this.focusSeam(this.pager.seamOfWorked()));
      }
    });
    afterNextRender(() => {
      const el = this.area().nativeElement;
      const report = (): void => this.pager.setAreaWidth(el.clientWidth);
      report();
      if (typeof ResizeObserver === 'undefined') {
        return;
      }
      const observer = new ResizeObserver(report);
      observer.observe(el);
      destroyRef.onDestroy(() => observer.disconnect());
    });
  }

  /** The line `seam` follows the mouse; the caret stays where it is. */
  protected dragSeam(seam: number, event: PointerEvent): void {
    if (event.button !== 0) {
      return;
    }
    event.preventDefault();
    const held = this.pager.holdSeam(seam);
    if (held === null) {
      return;
    }
    const from = event.clientX;
    const free = this.holdTexts();
    this.gesture.set('columns', true);
    followPointer(event, {
      cursor: 'col-resize',
      move: (ev) => held.moveTo(ev.clientX - from),
      end: () => {
        held.release();
        this.gesture.set('columns', false);
        free();
      },
    });
  }

  protected evenSeam(seam: number): void {
    const free = this.holdTexts();
    this.pager.evenSeam(seam);
    free();
  }

  /** Left and right move the line; Enter and Escape give the keyboard back. */
  protected onSeamKey(seam: number, event: KeyboardEvent): void {
    if (event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      const free = this.holdTexts();
      this.pager.nudgeSeam(seam, event.key === 'ArrowLeft' ? -KEY_STEP_PX : KEY_STEP_PX);
      free();
    } else if (event.key === 'Enter' || event.key === 'Escape') {
      this.leaveSeam();
    } else {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
  }

  protected onSeamFocus(event: FocusEvent): void {
    this.beforeSeam = event.relatedTarget instanceof HTMLElement ? event.relatedTarget : null;
  }

  private focusSeam(seam: number): void {
    this.area().nativeElement.querySelectorAll<HTMLElement>('.seam')[seam]?.focus({ preventScroll: true });
  }

  private leaveSeam(): void {
    const caret = this.area().nativeElement.querySelector<HTMLElement>(`[data-pane-id="${this.panes.focusedId()}"] .cm-content`);
    (this.beforeSeam?.isConnected ? this.beforeSeam : caret)?.focus({ preventScroll: true });
  }

  /** The texts stand still from now on until the function handed back was called and the last width is drawn. */
  private holdTexts(): () => void {
    const keep = holdText(this.area().nativeElement);
    this.keepText = keep;
    return () => {
      afterNextRender(
        () => {
          keep();
          if (this.keepText === keep) {
            this.keepText = null;
          }
        },
        { injector: this.injector },
      );
    };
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
