import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, ElementRef, computed, inject, signal } from '@angular/core';
import { Icon } from '../icons/icon';
import { I18nPipe } from '../i18n';
import { OverlayGuardDirective } from '../services/overlay-guard.directive';
import { SettingsTabService } from '../settings/settings-tab.service';
import { LiveBuildsService } from './live-builds.service';
import { LIVE_ERROR_KEYS, liveFailureKey, MENU_TITLES } from './live-view';

/**
 * The live builds' control at the rail's foot (req-1012, owner 2026-12-20): it appears only when there
 * is something to do — a build to try, a trial running in this window, a switch on its way, a trial that did not
 * start, or a build to go back to — with the orange dot while something waits for him. A click opens the menu right
 * at it, upward like the workspace switcher's: *Accept* first during a trial and *Reject…* behind it, asking what
 * went wrong in place; *Try* with the milestone titles and what the switch changes; *Back*; *Details…* opens
 * Settings → About. A trial no launcher works on any more offers *Clear trial* and *Reject…*; while a switch is on
 * its way every switch control is off.
 */
@Component({
  selector: 'app-live-builds-button',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon, I18nPipe, NgTemplateOutlet, OverlayGuardDirective],
  templateUrl: './live-builds-button.html',
  styleUrl: './live-builds-button.css',
  host: { '(document:keydown.escape)': 'close()' },
})
export class LiveBuildsButton {
  protected readonly live = inject(LiveBuildsService);
  private readonly settingsTab = inject(SettingsTabService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  protected readonly view = this.live.view;
  protected readonly menu = signal<{ readonly x: number; readonly bottom: number } | null>(null);
  /** The Reject form is open in the menu. */
  protected readonly rejecting = signal(false);
  protected readonly reason = signal('');

  /** A switch is on its way: handed over from here, or a launcher works on the live home. */
  protected readonly locked = computed(() => this.live.pending() || this.view().busy);
  protected readonly failureKey = liveFailureKey;
  protected readonly errorKeys = LIVE_ERROR_KEYS;

  protected readonly titleKey = computed(() => {
    switch (this.view().mode) {
      case 'offer':
        return 'live.button.offer';
      case 'trial':
      case 'switching':
        return 'live.button.trial';
      case 'failed':
      case 'stuck':
        return 'live.button.failed';
      default:
        return 'live.button.back';
    }
  });

  protected readonly shownTitles = computed(() => this.view().titles.slice(0, MENU_TITLES));
  protected readonly moreTitles = computed(() => Math.max(0, this.view().titles.length - MENU_TITLES));

  protected toggle(event: MouseEvent): void {
    if (this.menu() !== null) {
      this.close();
      return;
    }
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    this.menu.set({ x: rect.right + 4, bottom: window.innerHeight - rect.bottom });
    void this.live.refresh(true);
  }

  close(): void {
    if (this.menu() === null) {
      return;
    }
    this.menu.set(null);
    this.rejecting.set(false);
    this.reason.set('');
    this.host.nativeElement.querySelector<HTMLElement>('button.rb')?.focus();
  }

  protected tryOffer(): void {
    const build = this.view().build;
    this.menu.set(null);
    if (build !== null) {
      void this.live.tryBuild(build);
    }
  }

  protected accept(): void {
    this.menu.set(null);
    void this.live.accept();
  }

  protected confirmReject(): void {
    const reason = this.reason();
    this.close();
    void this.live.reject(reason);
  }

  protected back(): void {
    this.menu.set(null);
    void this.live.back();
  }

  protected clear(): void {
    this.menu.set(null);
    void this.live.clear();
  }

  protected dismiss(): void {
    this.menu.set(null);
    void this.live.dismiss();
  }

  protected details(): void {
    this.menu.set(null);
    this.settingsTab.open('about');
  }
}
