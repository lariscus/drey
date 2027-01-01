import { app, shell, type BrowserWindow } from 'electron';
import { NsisUpdater } from 'electron-updater';
import type { UpdateChannel } from '../../shared/config/schema';
import { i18n } from '../../shared/i18n';
import type { UpdatePhase, UpdateStatus } from '../../shared/ipc-api';
import { RELEASES_PAGE_URL, isPrerelease, isVersionSkipped } from '../../shared/updates';
import type { AppConfigStore } from '../app-config';
import { logLine } from '../logger';
import { linuxUpdaterClass, runsFromAppImage } from './linux-install';
import { withoutStagingId } from './no-staging-id';
import type { OwnVersionSource } from '../own-versions';
import { ReleaseLookup, type FoundRelease, type SdkVersion } from './release-lookup';
import { UpdateDialogs } from './update-dialogs';
import type { UpdaterHandle } from './updater-handle';

export type { UpdaterHandle } from './updater-handle';

/**
 * The in-app update system's main-process half (milestone 82, ADR-0074):
 * a state machine over electron-updater's GitHub-Releases flow, with
 * every ask as a native dialog and every quit through the ordinary
 * save-before-exit path.
 *
 * electron-updater only transports: `autoDownload` and
 * `autoInstallOnAppQuit` are off — Drey decides. The ask chain is
 * "update available → download?" then "downloaded → install now?";
 * "Skip this version" persists `updates.skippedVersion`.
 *
 * Three modes. A packaged Windows NSIS install and a Linux AppImage
 * update in place (download, then install at quit). A Linux install that
 * is not an AppImage (the .deb) is **notify-only**: the same check and
 * asks, but "Download" opens the releases page: a package manager
 * owns that install. A dev run, macOS and the Windows portable exe
 * report `unsupported` (releases-page fallback on a manual check).
 */

export interface UpdateServiceDeps {
  readonly getMainWindow: () => BrowserWindow | null;
  /** Quits through the exit prompt, told the stamp of the service in the release; the step runs once the window is closed, never after a cancel. */
  readonly quitThen: (step: () => void, nextService: string | null) => void;
  readonly appConfig: AppConfigStore;
  /** The installed plugins that run now and would not run on a Drey with this SDK, by name. */
  readonly pluginsStoppedBy: (sdk: SdkVersion) => Promise<readonly string[]>;
  /**
   * Constructs the updater; the default returns `null` unless this is a
   * packaged, non-portable Windows build. Specs inject a fake.
   */
  readonly createUpdater?: () => UpdaterHandle | null;
  /** The owner's own versions; null where Drey cannot install one. */
  readonly own?: OwnVersionSource | null;
  /** Notify-only mode (a .deb install); the default reads the platform. */
  readonly notifyOnly?: () => boolean;
}

function defaultCreateUpdater(): UpdaterHandle | null {
  if (!app.isPackaged) {
    return null;
  }
  if (process.platform === 'linux') {
    return withoutStagingId(new (linuxUpdaterClass())());
  }
  const portable = process.env['PORTABLE_EXECUTABLE_DIR'] !== undefined;
  if (process.platform !== 'win32' || portable) {
    return null;
  }
  return withoutStagingId(new NsisUpdater());
}

/** Linux, but not running from an AppImage: installed by a package manager. */
function defaultNotifyOnly(): boolean {
  return process.platform === 'linux' && !runsFromAppImage();
}

export class UpdateService {
  private readonly updater: UpdaterHandle | null;
  private readonly notifyOnly: boolean;
  private readonly lookup: ReleaseLookup | null;
  private channel: UpdateChannel;
  private phase: UpdatePhase = 'idle';
  private availableVersion: string | null = null;
  private stopsPlugins: readonly string[] = [];
  /** What the release says of its Drey Service. */
  private nextService: string | null = null;
  private progressPercent: number | null = null;
  private errorMessage: string | null = null;
  /** What runs once the window really closed: an installer, or the way back. */
  private atQuit: (() => void | Promise<void>) | null = null;
  private readonly dialogs: UpdateDialogs;
  private readonly listeners = new Set<(status: UpdateStatus) => void>();

  constructor(private readonly deps: UpdateServiceDeps) {
    this.dialogs = new UpdateDialogs(deps.getMainWindow);
    this.updater = (deps.createUpdater ?? defaultCreateUpdater)();
    this.notifyOnly = (deps.notifyOnly ?? defaultNotifyOnly)();
    this.channel = this.chosenChannel();
    this.lookup = this.updater === null ? null : new ReleaseLookup(this.updater, () => app.getVersion());
    if (this.updater === null) {
      this.phase = 'unsupported';
      return;
    }
    // Nothing happens unasked: no auto download, no install on quit.
    this.updater.autoDownload = false;
    this.updater.autoInstallOnAppQuit = false;
    this.updater.logger = {
      info: (m) => logLine(`[update] ${m}`),
      warn: (m) => logLine(`[update/warn] ${m}`),
      error: (m) => logLine(`[update/error] ${m}`),
    };
    this.updater.on('download-progress', (progress) => {
      this.progressPercent = Math.max(0, Math.min(100, Math.round(progress.percent)));
      this.setPhase('downloading');
    });
    this.updater.on('update-downloaded', (info) => this.arrived(info.version, false));
    deps.own?.on('update-downloaded', (info: { version: string }) => this.arrived(info.version, true));
    this.updater.on('error', (err) => {
      logLine(`[update] ${err.message}`);
    });
    deps.appConfig.onChange(() => this.followChoice());
  }

  /** A version is on this computer. One of the other source came too late: the choice changed meanwhile. */
  private arrived(version: string, own: boolean): void {
    if (own !== (this.channel === 'own') || !this.mayOffer(version)) {
      this.forget();
      return;
    }
    this.availableVersion = version;
    this.progressPercent = null;
    this.setPhase('downloaded');
    void this.askInstall();
  }

  /** The current status snapshot. */
  status(): UpdateStatus {
    return {
      phase: this.phase,
      currentVersion: app.getVersion(),
      availableVersion: this.availableVersion,
      channel: this.channel,
      updatesItself: this.updater !== null && !this.notifyOnly,
      ownVersions: this.updater !== null && this.deps.own != null,
      stopsPlugins: this.stopsPlugins,
      progressPercent: this.progressPercent,
      error: this.errorMessage,
    };
  }

  /** Observes every status change; returns an unsubscribe. */
  onStatus(listener: (status: UpdateStatus) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /**
   * The quiet check on app start (ADR-0074): runs when the config allows
   * it, asks about a new release unless that exact version was skipped,
   * and never complains — a failed startup check stays in the log.
   */
  async runStartupCheck(): Promise<void> {
    if (this.source === null || !this.deps.appConfig.get().updates.checkOnStartup) {
      return;
    }
    const skipped = this.deps.appConfig.get().updates.skippedVersion;
    await this.check(
      /* reportErrors */ false,
      async (version) => !isVersionSkipped(version, skipped) && !(this.channel === 'own' && (await this.deps.own?.wasLeft())),
    );
  }

  /**
   * A check the user asked for (Help menu, Settings → Updates). Failures
   * and the asks stay native dialogs; the positive "up to date" result
   * is status only — the renderer shows it as inline green text
   * (req-45), so it never blocks with a window.
   */
  async checkManually(): Promise<UpdateStatus> {
    await this.check(/* reportErrors */ true);
    return this.status();
  }

  /** The owner's own version that waits, while Drey looks for those; `skipped`: he passed it over, or went back from it. */
  async ownReady(): Promise<{ readonly label: string; readonly title: string; readonly skipped: boolean } | null> {
    const ready = this.channel === 'own' && !this.isBusy() ? await this.deps.own?.ready() : null;
    return ready == null ? null : { label: ready.label, title: ready.title, skipped: ready.left || isVersionSkipped(ready.label, this.deps.appConfig.get().updates.skippedVersion) };
  }

  /**
   * Downloads the found update. The completion ask ("install now?") comes
   * from the `update-downloaded` event. No-op without a found version or
   * mid-flow.
   */
  async download(): Promise<UpdateStatus> {
    if (this.source === null || this.availableVersion === null || this.isBusy()) {
      return this.status();
    }
    if (this.notifyOnly) {
      this.openReleasesPage();
      return this.status();
    }
    this.progressPercent = 0;
    this.setPhase('downloading');
    try {
      await this.source.downloadUpdate();
    } catch (err) {
      this.fail(err);
    }
    return this.status();
  }

  /**
   * Installs a downloaded update: the ordinary close path first (the
   * save-before-exit prompt decides over dirty tabs — a cancel leaves
   * everything as it was), and the installer runs once the app has quit
   * (`finishQuit`, wired to `will-quit` in `main.ts`).
   */
  install(): void {
    if (this.channel === 'own') {
      void this.askInstall();
    } else {
      this.close();
    }
  }

  private close(): void {
    const source = this.source;
    if (source === null || this.phase !== 'downloaded') {
      return;
    }
    this.deps.quitThen(() => {
      // Not silent: Drey's NSIS installer is the assisted one
      // (oneClick: false); the relaunch after install is the installer's
      // own default (electron-updater's autoRunAppAfterInstall).
      this.atQuit = () => source.quitAndInstall(false, true);
    }, this.nextService);
  }

  /** Asks, and goes back to the last own version that worked. */
  async goBack(): Promise<void> {
    const own = this.deps.own ?? null;
    if (own === null) {
      return;
    }
    const question = await own.backQuestion();
    if ('refused' in question) {
      await this.dialogs.info(question.refused, '');
    } else if (await this.dialogs.askGoBack(question)) {
      this.deps.quitThen(() => {
        this.atQuit = () => own.goBack();
      }, null);
    }
  }

  /**
   * At `will-quit` (all windows gone, will-quit hooks run): runs the
   * downloaded installer, which installs and relaunches Drey. One-shot —
   * the quit electron-updater itself triggers must not re-enter it.
   */
  async finishQuit(): Promise<void> {
    const step = this.atQuit;
    this.atQuit = null;
    try {
      await step?.();
    } catch (err) {
      logLine(`[update] install at quit failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  /** Opens the releases page in the system browser — the manual fallback. */
  openReleasesPage(): void {
    void shell.openExternal(RELEASES_PAGE_URL);
  }

  /** What the owner chose. A package manager's installation is only told about stable versions. */
  private chosenChannel(): UpdateChannel {
    const { channel } = this.deps.appConfig.get().updates;
    return this.updater === null || this.notifyOnly || (channel === 'own' && this.deps.own == null) ? 'stable' : channel;
  }

  /** The owner's own versions; null where Drey cannot install one. */
  get own(): OwnVersionSource | null {
    return this.updater === null ? null : (this.deps.own ?? null);
  }

  /** Where versions come from: GitHub, or the folder of the owner's own. */
  private get source(): UpdaterHandle | null {
    return this.channel === 'own' ? (this.deps.own ?? null) : this.updater;
  }

  private newest(): Promise<FoundRelease | null> {
    const own = this.channel === 'own' ? (this.deps.own ?? null) : null;
    return own === null ? this.lookup!.newest(this.channel === 'development' ? 'development' : 'stable') : own.checkForUpdates().then((found) => (found === null ? null : foundIn(found.updateInfo)));
  }

  private skip(version: string): void {
    const updates = this.deps.appConfig.get().updates;
    this.deps.appConfig.patch({ updates: { ...updates, skippedVersion: version } });
  }

  private mayOffer(version: string): boolean {
    return this.channel !== 'stable' || !isPrerelease(version);
  }

  /** The choice in Settings changed: what was found stays only if it may still be offered. A running step looks when it ends. */
  private followChoice(): void {
    const channel = this.chosenChannel();
    if (channel === this.channel) {
      return;
    }
    const otherSource = (channel === 'own') !== (this.channel === 'own');
    this.channel = channel;
    if (otherSource && !this.isBusy()) {
      this.forget();
    } else if (this.isBusy() || (this.availableVersion !== null && this.mayOffer(this.availableVersion))) {
      this.setPhase(this.phase);
    } else {
      this.forget();
    }
  }

  /** Back to "not checked yet". */
  private forget(): void {
    this.availableVersion = null;
    this.stopsPlugins = [];
    this.progressPercent = null;
    this.errorMessage = null;
    this.setPhase('idle');
  }

  /** Silent when the release does not say which SDK it has, or the plugins cannot be read: rather nothing than a guess. */
  private async stoppedBy({ sdk }: FoundRelease): Promise<readonly string[]> {
    if (sdk === null) {
      return [];
    }
    return this.deps.pluginsStoppedBy(sdk).catch((err: unknown) => {
      logLine(`[update] the plugins could not be compared: ${String(err)}`);
      return [];
    });
  }

  private async check(reportErrors: boolean, shouldAsk?: (version: string) => Promise<boolean>): Promise<void> {
    if (this.lookup === null) {
      if (reportErrors) {
        await this.dialogs.unsupported();
      }
      return;
    }
    if (this.isBusy()) {
      return;
    }
    this.errorMessage = null;
    this.setPhase('checking');
    const channel = this.channel;
    try {
      const found = await this.newest();
      if ((channel === 'own') !== (this.channel === 'own')) {
        this.forget(); // the other source was chosen during the look
        return;
      }
      if (found === null) {
        // The positive result is status only — no dialog (req-45): the
        // renderer shows it as green inline text (status bar / Updates
        // page), so a "nothing to do" answer never blocks the user.
        this.availableVersion = null;
        this.stopsPlugins = [];
        this.setPhase('up-to-date');
        return;
      }
      const { version } = found;
      const stopsPlugins = await this.stoppedBy(found);
      if (!this.mayOffer(version)) {
        this.forget(); // Stable was chosen during the look
        return;
      }
      this.stopsPlugins = stopsPlugins;
      this.nextService = found.service;
      this.availableVersion = version;
      this.setPhase('available');
      if (shouldAsk !== undefined && !(await shouldAsk(version))) {
        return; // the startup check for a skipped version: status only
      }
      if (this.channel === 'own') {
        const { error } = await this.download(); // a copy on this computer; the one question comes after it
        if (error !== null && reportErrors) {
          await this.dialogs.error(i18n.t('own_versions.problem.failed'), error);
        }
        return;
      }
      const choice = await this.dialogs.askDownload(version, this.notifyOnly, this.pluginsLine());
      if (choice === 'download') {
        await this.download();
      } else if (choice === 'skip') {
        this.skip(version);
      }
    } catch (err) {
      this.fail(err);
      if (reportErrors && this.channel === 'own') {
        await this.dialogs.error(i18n.t('own_versions.problem.failed'), String(this.errorMessage));
      } else if (reportErrors) {
        await this.dialogs.error(
          'The update check failed',
          `${err instanceof Error ? err.message : String(err)}\n\nCheck your internet connection ` +
            '(a corporate proxy can block github.com), or open the releases page in your browser.',
        );
      }
    }
  }

  private pluginsLine(): string | null {
    const names = this.stopsPlugins;
    return names.length === 0 ? null : i18n.t('settings.updates.stops_plugins', { count: names.length, names: names.join(', ') });
  }

  /** The notice of an own version is asked anew each time: what runs may have changed since. */
  private async askInstall(): Promise<void> {
    const version = this.availableVersion;
    if (version === null) {
      return;
    }
    if (this.channel !== 'own' || this.deps.own == null) {
      if (await this.dialogs.askInstall(version)) {
        this.close();
      }
      return;
    }
    const notice = await this.deps.own.notice();
    const choice = notice === null ? 'later' : await this.dialogs.askOwnInstall(notice);
    if (choice === 'install' && this.phase === 'downloaded') {
      this.close();
    } else if (choice === 'skip') {
      this.skip(version);
    }
  }

  /** A flow is already running (checking or downloading); a new one must not start. */
  private isBusy(): boolean {
    return this.phase === 'checking' || this.phase === 'downloading';
  }

  private fail(err: unknown): void {
    this.errorMessage = err instanceof Error ? err.message : String(err);
    this.progressPercent = null;
    this.setPhase('error');
  }

  private setPhase(phase: UpdatePhase): void {
    this.phase = phase;
    const status = this.status();
    for (const listener of [...this.listeners]) {
      try {
        listener(status);
      } catch {
        // A listener must never break the flow that notified it.
      }
    }
  }
}

function foundIn({ version, vendor }: { version: string; vendor: unknown }): FoundRelease {
  const { service = null } = vendor as { service?: string | null };
  return { version, sdk: null, service };
}
