import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { I18nPipe } from '../../i18n';
import { BandBar } from '../../tab-bar/band-bar';
import { PaneLeaf } from '../pane-leaf';
import type { AreaPager } from './area-pager';
import { PagerService } from './pager.service';
import { Seam } from './seam';
import type { SeamLine } from './seam-line';

/**
 * One area of the document area (req-763, ADR-0156): its tab bar drawn as the band (`BandBar`, req-766), and under it the
 * slots of the aperture side by side, with a line between two that he can drag. A slot shows a band pane (`PaneLeaf`); a
 * slot past an end of the band is the chrome, empty (req-767). `AreaPager` decides how many slots there are and how wide
 * each is; the component holds no layout of its own.
 */
@Component({
  selector: 'app-pane-pager',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [BandBar, I18nPipe, PaneLeaf, Seam],
  templateUrl: './pane-pager.html',
  styleUrl: './pane-pager.css',
})
export class PanePager {
  private readonly window = inject(PagerService);

  /** The area it draws; absent: the current one. */
  readonly area = input<AreaPager>();
  protected readonly pager = computed(() => this.area() ?? this.window.current());

  private readonly lines = computed<readonly SeamLine[]>(() => {
    const pager = this.pager();
    return Array.from({ length: pager.count() }, (_, seam) => ({
      value: () => pager.seamValue(seam),
      hold: () => pager.holdSeam(seam),
      even: () => pager.evenSeam(seam),
    }));
  });

  protected lineAt(seam: number): SeamLine {
    return this.lines()[seam];
  }
}
