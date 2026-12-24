import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import type { ServiceBlockRow } from '../../../../../shared/plugin-api/service-view';
import { ServiceStore } from '../api/service-store';

/** What the parts of the service show below their components (board 8a): titled blocks of gauges or of plain lines. */
@Component({
  selector: 'sw-part-blocks',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './part-blocks.html',
  styleUrl: './part-blocks.css',
})
export class PartBlocks {
  private readonly store = inject(ServiceStore);

  readonly blocks = computed(() => this.store.snapshot()?.blocks ?? []);

  /** A dot per place, true for a busy one. */
  dots({ busy, total }: NonNullable<ServiceBlockRow['places']>): readonly boolean[] {
    return Array.from({ length: total }, (_, index) => index < busy);
  }
}
