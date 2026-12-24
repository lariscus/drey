// i18n: catalog
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { I18nPipe } from '../../i18n';
import { LiveBuildsService } from '../../live/live-builds.service';
import { LIVE_ERROR_KEYS, liveFailureKey, rejectedRowsOf } from '../../live/live-view';
import { SettingsCard, SettingsRow } from '../settings-card/settings-card';

/**
 * Settings → About → *Builds* (req-1012): the detailed view of the live home a build was started from —
 * the current build, a trial with *Accept* and *Reject…*, a trial that did not start, the offer with its milestone
 * titles and *Try*, the previous build with *Back to previous*, and the rejected builds (with the tickets reopened,
 * or "no ticket" and their titles for the merging session). A stuck trial offers *Reject…* and *Clear trial*; an
 * offer withheld because the newest gated head does not contain the current build says so. Hidden when Drey was
 * not started from a live home.
 */
@Component({
  selector: 'app-settings-builds',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [I18nPipe, SettingsCard, SettingsRow],
  host: { style: 'display: contents' }, // i18n-ignore: a style, not text
  templateUrl: './settings-builds.html',
  styleUrl: './settings-builds.css',
})
export class SettingsBuilds {
  protected readonly live = inject(LiveBuildsService);
  protected readonly view = this.live.view;
  protected readonly rejected = computed(() => rejectedRowsOf(this.live.status()));
  /** A switch is on its way: handed over from here, or a launcher works on the live home. */
  protected readonly locked = computed(() => this.live.pending() || this.view().busy);
  protected readonly failureKey = liveFailureKey;
  protected readonly errorKeys = LIVE_ERROR_KEYS;
  protected readonly rejecting = signal(false);
  protected readonly reason = signal('');

  constructor() {
    void this.live.refresh(true);
  }

  protected confirmReject(): void {
    const reason = this.reason();
    this.rejecting.set(false);
    this.reason.set('');
    void this.live.reject(reason);
  }
}
