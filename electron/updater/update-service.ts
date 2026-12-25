import { app, dialog, shell, type BrowserWindow } from 'electron';
import { NsisUpdater } from 'electron-updater';
import type { UpdateChannel } from '../../shared/config/schema';
import { i18n } from '../../shared/i18n';
import type { UpdatePhase, UpdateStatus } from '../../shared/ipc-api';
import { RELEASES_PAGE_URL, isPrerelease, isVersionSkipped } from '../../shared/updates';
import type { AppConfigStore } from '../app-config';
import { logLine } from '../logger';
import { linuxUpdaterClass, runsFromAppImage } from './linux-install';
import { withoutStagingId } from './no-staging-id';
import { ReleaseLookup, type FoundRelease, type ReleaseSource, type SdkVersion } from './release-lookup';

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

/**
 * The slice of `NsisUpdater` the service drives — a structural seam so
 * specs can hand in a fake without electron-updater's machinery.
 */
export interface UpdaterHandle extends ReleaseSource {
  autoDownload: boolean;
  autoInstallOnAppQuit: boolean;
  logger: { info: (m: string) => void; warn: (m: string) => void; error: (m: string) => void } | null;
  on(event: 'download-progress', listener: (progress: { percent: number }) => void): unknown;
  on(event: 'update-downloaded', listener: (info: { version: string }) => void): unknown;
  on(event: 'error', listener: (err: Error) => void): unknown;
  downloadUpdate(): Promise<unknown>;
  quitAndInstall(isSilent?: boolean, isForceRunAfter?: boolean): void;
}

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
  /** Notify-only mode (a .deb install); the default reads the platform. */
  readonly notifyOnly?: () => boolean;
}

/** How the ask dialogs' answers map to the flow. */
type DownloadChoice = 'download' | 'skip' | 'later';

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
  /** Set when the window really closed and the installer should run at quit. */
  private installOnQuit = false;
  private readonly listeners = new Set<(status: UpdateStatus) => void>();

  constructor(private readonly deps: UpdateServiceDeps) {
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
    this.updater.on('update-downloaded', (info) => {
      if (!this.mayOffer(info.version)) {
        this.forget(); // Stable was chosen while a development state came in
        return;
      }
      this.availableVersion = info.version;
      this.progressPercent = null;
      this.setPhase('downloaded');
      void this.askInstall();
    });
    this.updater.on('error', (err) => {
      logLine(`[update] ${err.message}`);
    });
    deps.appConfig.onChange(() => this.followChoice());
  }

  /** The current status snapshot. */
  status(): UpdateStatus {
    return {
      phase: this.phase,
      currentVersion: app.getVersion(),
      availableVersion: this.availableVersion,
      channel: this.channel,
      updatesItself: this.updater !== null && !this.notifyOnly,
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
    if (!this.updater || !this.deps.appConfig.get().updates.checkOnStartup) {
      return;
    }
    const skipped = this.deps.appConfig.get().updates.skippedVersion;
    await this.check(
      /* reportErrors */ false,
      (version) => !isVersionSkipped(version, skipped),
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

  /**
   * Downloads the found update. The completion ask ("install now?") comes
   * from the `update-downloaded` event. No-op without a found version or
   * mid-flow.
   */
  async download(): Promise<UpdateStatus> {
    if (this.updater === null || this.availableVersion === null || this.isBusy()) {
      return this.status();
    }
    if (this.notifyOnly) {
      this.openReleasesPage();
      return this.status();
    }
    this.progressPercent = 0;
    this.setPhase('downloading');
    try {
      await this.updater.downloadUpdate();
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
    if (this.updater === null || this.phase !== 'downloaded') {
      return;
    }
    this.deps.quitThen(() => {
      this.installOnQuit = true;
    }, this.nextService);
  }

  /**
   * At `will-quit` (all windows gone, will-quit hooks run): runs the
   * downloaded installer, which installs and relaunches Drey. One-shot —
   * the quit electron-updater itself triggers must not re-enter it.
   */
  finishQuit(): void {
    if (!this.installOnQuit || this.updater === null) {
      return;
    }
    this.installOnQuit = false;
    try {
      // Not silent: Drey's NSIS installer is the assisted one
      // (oneClick: false); the relaunch after install is the installer's
      // own default (electron-updater's autoRunAppAfterInstall).
      this.updater.quitAndInstall(false, true);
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
    return this.updater === null || this.notifyOnly ? 'stable' : this.deps.appConfig.get().updates.channel;
  }

  private mayOffer(version: string): boolean {
    return this.channel === 'development' || !isPrerelease(version);
  }

  /** The choice in Settings changed: what was found stays only if it may still be offered. A running step looks when it ends. */
  private followChoice(): void {
    const channel = this.chosenChannel();
    if (channel === this.channel) {
      return;
    }
    this.channel = channel;
    if (this.isBusy() || (this.availableVersion !== null && this.mayOffer(this.availableVersion))) {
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

  private async check(reportErrors: boolean, shouldAsk?: (version: string) => boolean): Promise<void> {
    if (this.lookup === null) {
      if (reportErrors) {
        await this.showUnsupported();
      }
      return;
    }
    if (this.isBusy()) {
      return;
    }
    this.errorMessage = null;
    this.setPhase('checking');
    try {
      const found = await this.lookup.newest(this.channel);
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
      if (shouldAsk !== undefined && !shouldAsk(version)) {
        return; // the startup check for a skipped version: status only
      }
      const choice = await this.askDownload(version);
      if (choice === 'download') {
        await this.download();
      } else if (choice === 'skip') {
        const updates = this.deps.appConfig.get().updates;
        this.deps.appConfig.patch({
          updates: { ...updates, skippedVersion: version },
        });
      }
    } catch (err) {
      this.fail(err);
      if (reportErrors) {
        await this.showError(
          'The update check failed',
          `${err instanceof Error ? err.message : String(err)}\n\nCheck your internet connection ` +
            '(a corporate proxy can block github.com) — or open the releases page in your browser.',
        );
      }
    }
  }

  private async askDownload(version: string): Promise<DownloadChoice> {
    const { response } = await this.messageBox({
      type: 'info',
      title: 'Drey',
      message: 'A Drey update is available',
      detail:
        `Drey ${version} is available; this installation runs ${app.getVersion()}.\n\n` +
        (this.notifyOnly
          ? 'This installation is managed by your package manager. Download the new package from the Drey releases on GitHub.'
          : 'The download comes from the Drey releases on GitHub.') +
        (this.stopsPlugins.length > 0 ? `\n\n${this.pluginsLine()}` : ''),
      buttons: [
        this.notifyOnly ? 'Open releases page' : 'Download update',
        'Skip this version',
        'Remind me later',
      ],
      defaultId: 0,
      cancelId: 2,
      noLink: true,
    });
    return response === 0 ? 'download' : response === 1 ? 'skip' : 'later';
  }

  private pluginsLine(): string {
    return i18n.t('settings.updates.stops_plugins', { count: this.stopsPlugins.length, names: this.stopsPlugins.join(', ') });
  }

  private async askInstall(): Promise<void> {
    const version = this.availableVersion;
    if (version === null) {
      return;
    }
    const { response } = await this.messageBox({
      type: 'info',
      title: 'Drey',
      message: 'Update downloaded',
      detail:
        `Drey ${version} is downloaded and ready to install.\n\n` +
        'Installing closes Drey — the usual exit prompt asks about unsaved tabs first — ' +
        'and the installer relaunches it when done.',
      buttons: ['Install and restart', 'Later'],
      defaultId: 0,
      cancelId: 1,
      noLink: true,
    });
    if (response === 0) {
      this.install();
    }
  }

  private async showUnsupported(): Promise<void> {
    await this.showInfo(
      'This installation cannot update itself',
      'Updates install over the Windows setup (NSIS) build or a Linux AppImage. This is a development run, ' +
        'macOS, or the portable build. Download the new version from the ' +
        'releases page instead.',
    );
  }

  private showInfo(message: string, detail: string): Promise<void> {
    return this.messageBox({
      type: 'info',
      title: 'Drey',
      message,
      detail,
      buttons: ['OK'],
      noLink: true,
    }).then(() => undefined);
  }

  private showError(message: string, detail: string): Promise<void> {
    return this.messageBox({
      type: 'error',
      title: 'Drey',
      message,
      detail,
      buttons: ['OK'],
      noLink: true,
    }).then(() => undefined);
  }

  /** `dialog.showMessageBox`, attached to the main window when there is one. */
  private messageBox(options: Electron.MessageBoxOptions): Promise<Electron.MessageBoxReturnValue> {
    const owner = this.dialogOwner();
    return owner !== null ? dialog.showMessageBox(owner, options) : dialog.showMessageBox(options);
  }

  private dialogOwner(): BrowserWindow | null {
    const window = this.deps.getMainWindow();
    return window !== null && !window.isDestroyed() ? window : null;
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
