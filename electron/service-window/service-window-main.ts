/**
 * The service window process (req-165/166, ADR-0092): Drey Service's tray icon and its window, a client of the
 * service's and its sessions' HTTP APIs only. Started by the service
 * (`--tray` while `service.trayIcon` is shown, `--open` for Settings' *Open
 * Drey Service…*); `electron/boot.ts` branches here on the flag.
 *
 * One process per service home: Electron's single-instance lock under its
 * own userData (`<home>/service-window`) — a second start hands its
 * arguments to the first and exits with {@link HANDED_OVER_EXIT}. It leaves
 * when its service has gone, and when neither the icon nor the window is up.
 */
import { app, session } from 'electron';
import { existsSync, promises as fsp } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { pinChromiumLanguage } from '../chromium-language';
import { oneAtATime } from '../../shared/one-at-a-time';
import { HANDED_OVER_EXIT, SERVICE_WINDOW_CHANNELS } from '../../shared/service-window/contract';
import { isInstalled, regExe, registerServiceApp, SERVICE_APP_ID, SERVICE_TOAST_CLASS, serviceAppName } from './app-registration';
import { Confirmations } from './confirmations';
import { DreyLauncher } from './drey-launcher';
import { EventRelay } from './event-relay';
import { JsonHttp } from './json-http';
import { LocalModelProbe } from './local-model-probe';
import { PartLooks } from './part-looks';
import { NoticeFile } from './notice-record';
import { PartNotices } from './part-notices';
import { ServiceCalls } from './service-calls';
import { ServiceEndpoints } from './service-endpoints';
import { parseWindowArgs, type WindowArgs } from './service-window-args';
import { SnapshotSource } from './snapshot-source';
import { StatusIcons, dreyIconPath } from './status-icons';
import { SystemNotices } from './system-notices';
import { TrayController, type TrayDeps } from './tray-controller';
import { refuseAll } from '../page-permissions';
import { ServiceWindowController, windowPaths } from './window-controller';
import { WindowIpc } from './window-ipc';

const TICK_MS = 3_000;
/** Ticks without its service before the process leaves (a restart takes a moment). */
const GONE_TICKS = 4;

const args = parseWindowArgs(process.argv);
const home = args.home ?? path.join(os.homedir(), '.drey-engine');
// Drey's own userData (its app-config.json names the local model), read before this process takes its own.
const dreyUserData = app.getPath('userData');
app.setPath('userData', path.join(home, 'service-window'));
app.setName(serviceAppName());
// A tray and a plain text window need no GPU: no GPU process, less memory (the owner watches it).
app.disableHardwareAcceleration();
// D-126: Chromium's own strings in English, like Drey's.
pinChromiumLanguage(app);

/**
 * Only an installed Drey shows notifications from here. For one, Electron and this process write into the user's
 * registry and Start menu, and only the uninstaller clears that up: a checkout, an unpacked build and the portable Drey
 * have none.
 */
function noticesOf(drey: DreyLauncher): TrayDeps['notices'] {
  if (!app.isPackaged || (process.platform === 'win32' && !isInstalled(process.execPath, existsSync))) {
    return { look: () => undefined };
  }
  const icon = dreyIconPath(app.getAppPath(), true, process.resourcesPath, 'png');
  const board = new SystemNotices(async () => (process.platform === 'win32' ? registerServiceApp(icon, regExe) : undefined));
  return new PartNotices(board, drey, new NoticeFile(path.join(home, 'service-window', 'notices.json')));
}

class ServiceWindowProcess {
  private trayMode: boolean;
  private goneTicks = 0;
  private readonly endpoints = new ServiceEndpoints(home, (file) => fsp.readFile(file, 'utf8'));
  private readonly calls = new ServiceCalls(this.endpoints, new JsonHttp());
  private readonly looks = new PartLooks();
  private readonly icons = new StatusIcons(
    dreyIconPath(app.getAppPath(), app.isPackaged, process.resourcesPath, 'png'),
    dreyIconPath(app.getAppPath(), app.isPackaged, process.resourcesPath, 'ico'),
  );
  private readonly window = new ServiceWindowController(windowPaths(app.getAppPath(), __dirname), this.icons);
  private readonly confirmations = new Confirmations(() => this.window.current);
  private readonly drey = new DreyLauncher(process.execPath, app.getAppPath());
  private readonly snapshots = new SnapshotSource(
    this.calls,
    new LocalModelProbe(async () => (JSON.parse(await fsp.readFile(path.join(dreyUserData, 'app-config.json'), 'utf8')) as { llm?: unknown }).llm),
    this.looks,
  );
  private readonly tray = new TrayController({
    calls: this.calls,
    looks: this.looks,
    notices: noticesOf(this.drey),
    confirmations: this.confirmations,
    drey: this.drey,
    pictures: this.icons,
    openWindow: () => this.openWindow(),
  });
  private readonly relay = new EventRelay(this.endpoints, (event) => this.window.send(SERVICE_WINDOW_CHANNELS.event, event));

  constructor(private readonly servicePid: number | null, first: WindowArgs) {
    this.trayMode = first.tray;
  }

  start(first: WindowArgs): void {
    new WindowIpc({ calls: this.calls, snapshots: this.snapshots, confirmations: this.confirmations, drey: this.drey, window: this.window }).register();
    this.window.onClosed(() => {
      this.relay.stop();
      this.leaveIfIdle();
    });
    this.tray.setVisible(this.trayMode);
    this.take(first);
    setInterval(() => void this.tick(), TICK_MS);
    void this.tick();
  }

  /** The arguments of this start or of a later one handed over. */
  take(next: WindowArgs): void {
    if (next.tray) {
      this.trayMode = true;
    }
    if (next.open) {
      this.openWindow();
    }
  }

  private openWindow(): void {
    this.relay.start();
    this.window.show('components');
  }

  /** A slow service is waited for, not asked beside. */
  private readonly tick = oneAtATime(() => this.look());

  private async look(): Promise<void> {
    const set = await this.endpoints.read();
    const mine = set !== null && (this.servicePid === null || set.pid === this.servicePid);
    this.goneTicks = mine ? 0 : this.goneTicks + 1;
    if (this.goneTicks >= GONE_TICKS) {
      app.quit();
      return;
    }
    const wanted = await this.snapshots.trayWanted();
    this.tray.setVisible(this.trayMode && wanted !== false);
    await this.tray.refresh();
    this.window.setStatus(this.tray.windowStatus);
    this.leaveIfIdle();
  }

  private leaveIfIdle(): void {
    if (!this.tray.visible && this.window.current === null) {
      app.quit();
    }
  }
}

if (!app.requestSingleInstanceLock()) {
  app.exit(HANDED_OVER_EXIT);
} else {
  app.setAppUserModelId(SERVICE_APP_ID);
  if (process.platform === 'win32') {
    app.setToastActivatorCLSID(SERVICE_TOAST_CLASS);
  }
  const process$ = new ServiceWindowProcess(args.servicePid, args);
  app.on('second-instance', (_event, argv) => process$.take(parseWindowArgs(argv)));
  // The window closing is not the end: the tray (and the service) go on.
  app.on('window-all-closed', () => undefined);
  void app.whenReady().then(() => {
    refuseAll(session.defaultSession);
    process$.start(args);
  });
}
