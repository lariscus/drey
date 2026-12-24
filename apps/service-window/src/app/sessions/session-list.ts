import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { McI18n } from '@angular-text/i18n.service';
import { McI18nPipe } from '@angular-text/i18n.pipe';
import { ServiceStore } from '../api/service-store';
import { SessionsState } from '../api/sessions-state';
import { sessionList } from '../present/session-list';
import { Icon } from '../ui/icon';

/** Board 8b's left list: summary, one row per live session, the ended-today group. */
@Component({
  selector: 'sw-session-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [McI18nPipe, Icon],
  templateUrl: './session-list.html',
  styleUrl: './session-list.css',
})
export class SessionList {
  private readonly store = inject(ServiceStore);
  private readonly i18n = inject(McI18n);
  protected readonly state = inject(SessionsState);

  readonly list = computed(() => sessionList(this.i18n, this.store.runs(), this.store.now(), this.store.snapshot()?.sessions ?? {}));

  /** Stop and release are the same action for now: both end the run's hold. */
  stop(key: string): void {
    void this.state.act(key, 'stop');
  }

  toggleEnded(): void {
    this.state.showEnded.update((shown) => !shown);
  }
}
