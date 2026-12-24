import {
  ChangeDetectionStrategy,
  Component,
  DOCUMENT,
  DestroyRef,
  ElementRef,
  HostListener,
  afterNextRender,
  inject,
  viewChild,
} from '@angular/core';
import { BandBar } from '../../tab-bar/band-bar';
import { PaneService } from '../pane.service';
import { PaneLeaf } from '../pane-leaf';
import { PagerService } from './pager.service';

/**
 * The document area (req-763): the tab bar drawn as the band (`BandBar`,
 * req-766), and under it the slots of the aperture side by side, equal, with a 1 px seam and nothing to drag.
 * A slot shows a band pane (`PaneLeaf`); a slot past an end of the band is the chrome, empty (req-767). It
 * reports its width to `PagerService`, which decides how many slots fit; it holds no state of its own.
 */
@Component({
  selector: 'app-pane-pager',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [BandBar, PaneLeaf],
  templateUrl: './pane-pager.html',
  styleUrl: './pane-pager.css',
})
export class PanePager {
  protected readonly pager = inject(PagerService);
  private readonly panes = inject(PaneService);
  private readonly document = inject(DOCUMENT);
  private readonly area = viewChild.required<ElementRef<HTMLElement>>('area');

  constructor() {
    const destroyRef = inject(DestroyRef);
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
