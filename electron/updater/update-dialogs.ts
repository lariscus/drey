// i18n: catalog
import { app, dialog, type BrowserWindow } from 'electron';
import { i18n } from '../../shared/i18n';
import type { BoxText } from '../own-versions';

/** How the answers map to the flow. */
export type DownloadChoice = 'download' | 'skip' | 'later';
export type OwnChoice = 'install' | 'later' | 'skip';

const LATER = 2;

/** The questions of the update flow, as dialogs of the system over the main window. */
export class UpdateDialogs {
  constructor(private readonly mainWindow: () => BrowserWindow | null) {}

  async askDownload(version: string, notifyOnly: boolean, pluginsLine: string | null): Promise<DownloadChoice> {
    const response = await this.show({
      type: 'info',
      title: 'Drey',
      message: 'A Drey update is available',
      detail:
        `Drey ${version} is available; this installation runs ${app.getVersion()}.\n\n` +
        (notifyOnly
          ? 'This installation is managed by your package manager. Download the new package from the Drey releases on GitHub.'
          : 'The download comes from the Drey releases on GitHub.') +
        (pluginsLine === null ? '' : `\n\n${pluginsLine}`),
      buttons: [notifyOnly ? 'Open releases page' : 'Download update', 'Skip this version', 'Remind me later'],
      defaultId: 0,
      cancelId: LATER,
    });
    return response === 0 ? 'download' : response === 1 ? 'skip' : 'later';
  }

  async askInstall(version: string): Promise<boolean> {
    const response = await this.show({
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
    });
    return response === 0;
  }

  /** The one question about an own version. */
  async askOwnInstall({ message, detail }: BoxText): Promise<OwnChoice> {
    const response = await this.show({
      type: 'info',
      title: i18n.t('own_versions.notice.title'),
      message,
      detail,
      buttons: [i18n.t('own_versions.notice.install'), i18n.t('own_versions.notice.later'), i18n.t('own_versions.notice.skip')],
      defaultId: 0,
      cancelId: 1,
    });
    return response === 0 ? 'install' : response === LATER ? 'skip' : 'later';
  }

  async askGoBack({ message, detail }: BoxText): Promise<boolean> {
    const buttons = [i18n.t('own_versions.back.button'), i18n.t('own_versions.back.cancel')];
    return (await this.show({ type: 'question', title: 'Drey', message, detail, buttons, defaultId: 0, cancelId: 1 })) === 0;
  }

  async unsupported(): Promise<void> {
    await this.info(
      'This installation cannot update itself',
      'Updates install over the Windows setup (NSIS) build or a Linux AppImage. This is a development run, ' +
        'macOS, or the portable build. Download the new version from the ' +
        'releases page instead.',
    );
  }

  async info(message: string, detail: string): Promise<void> {
    await this.show({ type: 'info', title: 'Drey', message, detail, buttons: ['OK'] });
  }

  async error(message: string, detail: string): Promise<void> {
    await this.show({ type: 'error', title: 'Drey', message, detail, buttons: ['OK'] });
  }

  private async show(options: Electron.MessageBoxOptions): Promise<number> {
    const window = this.mainWindow();
    const asked = { ...options, noLink: true };
    const { response } = window === null || window.isDestroyed() ? await dialog.showMessageBox(asked) : await dialog.showMessageBox(window, asked);
    return response;
  }
}
