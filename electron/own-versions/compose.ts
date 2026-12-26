// i18n: catalog
import { app, dialog, shell } from 'electron';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import * as path from 'node:path';
import { promisify } from 'node:util';
import { i18n } from '../../shared/i18n';
import type { PluginManifest } from '../../shared/plugin-api';
import { osCipher } from '../app-config';
import { logFileLocation, logLine } from '../logger';
import { installKept } from '../plugin-host';
import { ServiceHome, serviceHomeOf } from '../service';
import { HelperLaunch, POWERSHELL, wayBackArguments } from './helper-launch';
import { KeptPackages } from './kept-packages';
import { OwnVersionSource, type OwnVersionSourceDeps } from './own-version-source';
import { OwnVersions } from './own-versions';
import { ChangeSettlement, type Settled, type StuckAnswer } from './settle-change';
import { SettingsCopy } from './settings-copy';
import { UpReport } from './up-report';
import { VersionsHome } from './versions-home';

/** How long the settings of Drey Service wait for a service that boots. */
const SERVICE_WAIT_MS = 15_000;
/** Where electron-builder's setup keeps a copy of itself (`APP_INSTALLER_STORE_FILE`). */
const SETUP_COPY = path.join('drey-updater', 'installer.exe');

export interface OwnVersionParts {
  readonly source: OwnVersionSource;
  readonly versions: OwnVersions;
  readonly report: UpReport;
}

export interface OwnVersionWiring extends Pick<OwnVersionSourceDeps, 'folder' | 'work'> {
  readonly manifests: () => Promise<readonly PluginManifest[]>;
  readonly pluginNames: () => Promise<ReadonlyMap<string, string>>;
  /** Whether a plugin runs or is switched off. */
  readonly isUp: (id: string) => boolean;
}

/** Own versions go over the installed Drey of Windows: not over a development run, the portable one, or another system. */
export const canInstallOwn = (): boolean => app.isPackaged && process.platform === 'win32' && process.env['PORTABLE_EXECUTABLE_DIR'] === undefined;

const consoleLog = (message: string): void => logLine(`[own versions] ${message}`);

/** The rooms every part works in. */
function rooms(): { home: VersionsHome; packages: KeptPackages; settings: SettingsCopy; plugins: string; serviceHome: string } {
  const [userData, serviceHome] = [app.getPath('userData'), serviceHomeOf()];
  const home = new VersionsHome(serviceHome);
  const plugins = path.join(userData, 'plugins');
  const setupCopy = path.join(process.env['LOCALAPPDATA'] ?? '', SETUP_COPY);
  return { home, plugins, serviceHome, packages: new KeptPackages({ folder: home.packages, disk: home.disk, plugins, setupCopy, versionOf }), settings: new SettingsCopy({ userData, serviceHome }, home.disk) };
}

/** There is no window of Drey yet, so the box stands for itself. */
async function askStuck(cause: string): Promise<StuckAnswer> {
  const { response } = await dialog.showMessageBox({
    type: 'warning',
    title: 'Drey',
    message: i18n.t('own_versions.stuck.message'),
    detail: `${cause}\n\n${i18n.t('own_versions.stuck.text')}`,
    buttons: [i18n.t('own_versions.stuck.again'), i18n.t('own_versions.stuck.as_it_is')],
    cancelId: 0,
    noLink: true,
  });
  return response === 1 ? 'as_it_is' : 'again';
}

/** Finishes a change of versions; before anything reads the settings or a plugin. It asks when that fails, and never rejects. */
export function settleOwnVersions(): Promise<Settled> {
  const { home, packages, settings, plugins, serviceHome } = rooms();
  const service = new ServiceHome(serviceHome, consoleLog);
  return new ChangeSettlement({
    home,
    packages,
    settings,
    drey: app.getVersion(),
    installPlugin: (id, kept) => installKept(plugins, id, kept, consoleLog),
    whileServiceRests: async (write) => (await service.change({ running: () => Promise.resolve(false), stopped: () => write().then(() => true) }, { waitMs: SERVICE_WAIT_MS })) === true,
    t: (key, params) => i18n.t(key, params),
    now: () => new Date(),
    log: consoleLog,
  }).settleOrAsk(askStuck);
}

export function ownVersionsOf({ folder, work, manifests, pluginNames, isUp }: OwnVersionWiring): OwnVersionParts {
  const { home, packages, settings, serviceHome } = rooms();
  const versions = new OwnVersions({
    home,
    packages,
    settings,
    places: { userData: app.getPath('userData'), serviceHome },
    helper: new HelperLaunch(home, process.resourcesPath),
    cipher: osCipher,
    drey: app.getVersion(),
    program: process.execPath,
    log: logFileLocation() ?? home.log,
    folder,
    manifests,
    pluginNames,
    shortcut: () => layShortcut(home),
    now: () => new Date(),
  });
  const source = new OwnVersionSource({ versions, folder, work, putAside: home.putAside, relaunch: () => app.relaunch(), log: consoleLog });
  return { source, versions, report: new UpReport(async () => Object.keys((await versions.state()).running.plugins), isUp, () => versions.up()) };
}

/** The way back in the Start menu, for a Drey that does not start. Only for the installed Drey, whose uninstaller removes it (`build/installer.nsh`). */
function layShortcut(home: VersionsHome): void {
  const folder = path.dirname(process.execPath);
  if (!existsSync(path.join(folder, `Uninstall ${path.basename(process.execPath)}`))) {
    return;
  }
  const link = path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', `${i18n.t('own_versions.shortcut')}.lnk`);
  const args = wayBackArguments(home, i18n.t('own_versions.box.may_not_run', { folder: home.packages })).map((part) => (/\s/.test(part) ? `"${part}"` : part)).join(' ');
  if (!shell.writeShortcutLink(link, 'create', { target: POWERSHELL, args, icon: process.execPath, iconIndex: 0 })) {
    consoleLog('the way back could not be put into the Start menu');
  }
}

/** The version a setup program names. The path is handed over by the environment, so that it needs no quoting. */
async function versionOf(program: string): Promise<string | null> {
  if (!existsSync(program)) {
    return null;
  }
  const { stdout } = await promisify(execFile)(POWERSHELL, ['-NoProfile', '-NonInteractive', '-Command', '(Get-Item -LiteralPath $env:DREY_SETUP).VersionInfo.ProductVersion'], { env: { ...process.env, DREY_SETUP: program }, windowsHide: true });
  return stdout.trim() || null;
}
