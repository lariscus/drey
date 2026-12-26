import { Injectable, inject, signal } from '@angular/core';
import type { UpdateStatus } from '../../../shared/ipc-api';
import type { OwnVersionsView } from '../../../shared/own-versions';
import { isPrerelease } from '../../../shared/updates';
import { I18nService } from '../i18n';

/**
 * The update system's renderer half (milestone 82, ADR-0074): mirrors
 * the main-side flow's status and forwards the user's triggers. The
 * whole flow — the check against the GitHub releases, the download, the
 * install that quits through the save-before-exit prompt — runs in the
 * main process, and so do the result dialogs; this service is a thin,
 * display-facing facade (the renderer stays off the network, CSP or not).
 */
@Injectable({ providedIn: 'root' })
export class UpdateService {
  /** The last status main pushed (or answered); `null` before the first. */
  readonly status = signal<UpdateStatus | null>(null);

  /**
   * A short-lived green line for the status bar (req-45): the positive
   * "no update" answer of a manual check, shown inline instead of a
   * dialog. `null` when there is nothing to show; auto-clears after a
   * few seconds.
   */
  readonly notice = signal<string | null>(null);

  /** The owner's own versions; null while another choice counts, or where Drey cannot install one. */
  readonly own = signal<OwnVersionsView | null>(null);

  private readonly i18n = inject(I18nService);
  private noticeTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    const api = typeof window !== 'undefined' ? window.dreyApi : undefined;
    if (api === undefined) {
      return;
    }
    api.onUpdateStatusChanged((status) => this.take(status));
    void api.getUpdateStatus().then((status) => this.take(status));
  }

  /**
   * Help menu / Settings → Updates "Check for updates". The asks and
   * failures surface as native dialogs from main; the positive result
   * becomes the status-bar notice (req-45).
   */
  checkNow(): void {
    void window.dreyApi?.checkForUpdates().then((status) => {
      if (status.phase === 'up-to-date') {
        this.showNotice(this.upToDateText(status));
      }
    });
  }

  /** The owner says that the running version works. */
  acceptOwn(): void {
    void window.dreyApi?.acceptOwnVersion().then((own) => this.own.set(own));
  }

  /** Main asks first; Drey ends when he goes back. */
  goBack(): void {
    void window.dreyApi?.goBackToOwnVersion();
  }

  private take(status: UpdateStatus | null): void {
    this.status.set(status);
    if (status?.channel !== 'own') {
      this.own.set(null);
    } else if (status.phase !== 'checking') {
      void window.dreyApi?.getOwnVersions().then((own) => this.own.set(own));
    }
  }

  /** What "nothing newer" means here: a development state is not the latest version for somebody who looks for stable ones. */
  upToDateText({ channel, currentVersion }: UpdateStatus): string {
    if (channel === 'own') {
      return this.i18n.t('settings.updates.own.none');
    }
    const between = channel === 'stable' && isPrerelease(currentVersion);
    return this.i18n.t(between ? 'settings.updates.status.no_newer_stable' : 'settings.updates.status.up_to_date', { version: currentVersion });
  }

  private showNotice(text: string): void {
    this.notice.set(text);
    if (this.noticeTimer !== null) {
      clearTimeout(this.noticeTimer);
    }
    this.noticeTimer = setTimeout(() => this.notice.set(null), 6_000);
  }

  /** Downloads the found update; progress arrives through the status push. */
  download(): void {
    void window.dreyApi?.downloadUpdate();
  }

  /**
   * Installs a downloaded update: closes through the exit prompt, runs
   * the installer, relaunches. The invoking renderer goes down with the
   * window — fire-and-forget by design.
   */
  install(): void {
    void window.dreyApi?.installUpdate();
  }

  /** The manual-download fallback (portable build, blocked network, …). */
  openReleasesPage(): void {
    void window.dreyApi?.openReleasesPage();
  }
}
