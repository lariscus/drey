// i18n: catalog
import { i18n } from '../../shared/i18n';
import type { OwnVersionsView, ShownVersion, VersionReceipt } from '../../shared/own-versions';
import type { UpdaterHandle } from '../updater/updater-handle';
import { causeOf } from './change-cause';
import type { Offer } from './offer';
import type { OwnVersions } from './own-versions';
import { labelOf, pluginLabels, sameSetup, type Setup } from './setup';
import { UnreadableError } from './version-files';
import { backText, changedText, noticeText, type BoxText, type RunningWork } from './version-words';

export interface OwnVersionSourceDeps {
  readonly versions: OwnVersions;
  readonly folder: () => string;
  /** Where the settings a way back replaces are kept. */
  readonly putAside: string;
  /** What runs now and ends with Drey; `next` is the stamp of the service that comes. */
  readonly work: (next: string | null) => Promise<RunningWork>;
  /** Starts Drey again: the installation did not come about. */
  readonly relaunch: () => void;
  readonly log: (message: string) => void;
}

type Downloaded = (info: { version: string }) => void;

/**
 * The folder of the owner's own versions in the place of electron-updater: a look lists the folder and asks nobody else,
 * the download is a checked copy, and the installation is left to the helper outside Drey. A version is named as it is
 * called, `Drey 0.10.0-rc.3` or `Crew 1.1.0-rc.7`.
 */
export class OwnVersionSource implements UpdaterHandle {
  channel: string | null = null;
  allowPrerelease = true;
  allowDowngrade = false;
  autoDownload = false;
  autoInstallOnAppQuit = false;
  logger: UpdaterHandle['logger'] = null;

  private offer: Offer = { receipt: null, heldBack: null };
  private readonly downloaded: Downloaded[] = [];

  constructor(private readonly deps: OwnVersionSourceDeps) {}

  on(event: 'download-progress' | 'update-downloaded' | 'error', listener: Downloaded | ((progress: { percent: number }) => void) | ((error: Error) => void)): void {
    if (event === 'update-downloaded') {
      this.downloaded.push(listener as Downloaded);
    }
  }

  async checkForUpdates(): Promise<{ updateInfo: { version: string; vendor: unknown } } | null> {
    this.offer = await this.deps.versions.find();
    const { receipt } = this.offer;
    return receipt === null ? null : { updateInfo: { version: labelOf(receipt), vendor: { service: this.nextService(receipt) } } };
  }

  /** The newest version that could be installed now. What a running installation goes by stays as it is. */
  async ready(): Promise<{ readonly label: string; readonly title: string; readonly left: boolean } | null> {
    const { receipt } = await this.deps.versions.find();
    return receipt === null ? null : { label: labelOf(receipt), title: receipt.title, left: (await this.deps.versions.state()).left.includes(receipt.name) };
  }

  /** The stamp of the service that comes; null when a plugin comes too, for its part is another one then. */
  private nextService({ parts }: VersionReceipt): string | null {
    return parts.length === 1 ? (parts[0]!.service ?? null) : null;
  }

  async downloadUpdate(): Promise<void> {
    const { receipt } = this.offer;
    if (receipt === null) {
      return;
    }
    await this.deps.versions.prepare(receipt).catch((error: unknown) => {
      throw new Error(causeOf(error, (key, params) => i18n.t(key, params)), { cause: error });
    });
    this.downloaded.forEach((listener) => listener({ version: labelOf(receipt) }));
  }

  async quitAndInstall(): Promise<void> {
    const { receipt } = this.offer;
    if (receipt !== null) {
      await this.leave(() => this.deps.versions.install(receipt));
    }
  }

  /** Drey ends and the last version that worked comes in its place. */
  goBack(): Promise<void> {
    return this.leave(() => this.deps.versions.goBack());
  }

  /** The owner went back from this version: a start does not ask about it again. */
  async wasLeft(): Promise<boolean> {
    const { receipt } = this.offer;
    return receipt !== null && (await this.deps.versions.state()).left.includes(receipt.name);
  }

  async notice(): Promise<BoxText | null> {
    const { receipt } = this.offer;
    if (receipt === null) {
      return null;
    }
    const [work, { running, worked }] = [await this.deps.work(this.nextService(receipt)), await this.deps.versions.wayBack()];
    // What runs becomes the version to go back to when it is the one that worked.
    const staysDrey = receipt.parts.every(({ kind }) => kind === 'plugin') && running.drey === worked.drey;
    return noticeText(receipt, work, { worked, possible: staysDrey || worked.installer !== null });
  }

  /** The question before going back, or why that is not possible. */
  async backQuestion(): Promise<BoxText | { readonly refused: string }> {
    const { versions } = this.deps;
    const { running, worked, possible } = await versions.wayBack();
    const sound = possible && (await versions.checkWayBack().then(() => true, (error: unknown) => this.logged(error)));
    if (!sound) {
      return { refused: whyNoWayBack(running, worked) };
    }
    return backText({ running, worked, changed: changedText(await versions.changed().catch(() => null)), putAside: this.deps.putAside });
  }

  async accept(): Promise<OwnVersionsView | null> {
    await this.deps.versions.accept();
    return this.view();
  }

  /** Null while the notes of the versions cannot be read: Drey said so at its start. */
  async view(): Promise<OwnVersionsView | null> {
    const back = await this.deps.versions.wayBack().catch((error: unknown) => (error instanceof UnreadableError ? this.logged(error) : Promise.reject(error)));
    if (back === false) {
      return null;
    }
    const { running, worked, possible } = back;
    const { receipt, heldBack } = this.offer;
    return {
      folder: this.deps.folder(),
      running: { ...shown(running), since: running.since },
      runningWorked: sameSetup(running, worked),
      worked: sameSetup(running, worked) ? null : { ...shown(worked), until: worked.until },
      noWayBack: possible || (sameSetup(running, worked) && worked.installer !== null) ? null : whyNoWayBack(running, worked),
      offered: receipt === null ? null : { id: receipt.name, label: labelOf(receipt), plugins: [], title: receipt.title, ticket: receipt.ticket },
      heldBack,
    };
  }

  /** Runs at the very end of Drey: what goes wrong is told by the Drey that starts again. */
  private async leave(change: () => Promise<boolean>): Promise<void> {
    let why = i18n.t('own_versions.problem.no_helper');
    const begun = await change().catch((error: unknown) => {
      why = `${why}\n\n${causeOf(error, (key, params) => i18n.t(key, params))}`;
      return this.logged(error);
    });
    if (!begun) {
      await this.deps.versions.failed(why).catch((error: unknown) => this.logged(error));
      this.deps.relaunch();
    }
  }

  private logged(error: unknown): false {
    this.deps.log(`own versions: ${error instanceof Error ? error.message : String(error)}`);
    return false;
  }
}

/** Without its installer a version cannot come back, also the one that runs once another is installed. */
function whyNoWayBack(running: Setup, worked: Setup): string {
  const byInstaller = worked.installer === null && (running.drey !== worked.drey || sameSetup(running, worked));
  return i18n.t(byInstaller ? 'own_versions.no_way_back' : 'own_versions.no_way_back_files', { version: worked.label });
}

function shown(setup: Setup): ShownVersion {
  return { id: setup.id, label: setup.label, plugins: pluginLabels(setup), title: setup.title, ticket: setup.ticket };
}
