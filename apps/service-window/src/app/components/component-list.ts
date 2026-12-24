import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { McI18n } from '@angular-text/i18n.service';
import type { ComponentAction } from '../../../../../shared/service-window/contract';
import { ServiceStore } from '../api/service-store';
import { componentRows, type ComponentRowVm } from '../present/component-rows';
import { Icon } from '../ui/icon';

/** The component rows of board 8a, before them the parts that did not start; the hovered row shows its restart / stop / start buttons. */
@Component({
  selector: 'sw-component-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon],
  templateUrl: './component-list.html',
  styleUrl: './component-list.css',
})
export class ComponentList {
  private readonly store = inject(ServiceStore);
  private readonly i18n = inject(McI18n);

  readonly rows = computed(() => componentRows(this.i18n, this.store.snapshot()));

  act({ component }: ComponentRowVm, action: ComponentAction): void {
    if (component === null) {
      return;
    }
    void this.store.api
      .component(component, action)
      .catch(() => undefined)
      .then(() => this.store.refresh());
  }
}
