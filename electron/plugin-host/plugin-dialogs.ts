/**
 * The system dialogs a plugin asks for (`ctx.app.pickFile`, `ctx.app.ask`): they belong to the window that asked, else
 * to the main window, so none opens behind Drey, and no plugin needs a window for one.
 */
import { BrowserWindow, dialog, webContents, type OpenDialogOptions } from 'electron';
import type { AskOptions, PickFileOptions } from '../../shared/plugin-api';

export class PluginDialogs {
  constructor(private readonly mainWindow: () => BrowserWindow | null) {}

  /** The chosen paths; none when the dialog is cancelled. */
  async pickFile(options: PickFileOptions): Promise<readonly string[]> {
    const window = this.windowOf(options.windowId);
    const asked = openDialogOptions(options);
    const picked = window === null ? await dialog.showOpenDialog(asked) : await dialog.showOpenDialog(window, asked);
    return picked.canceled ? [] : picked.filePaths;
  }

  /** The place of the pressed button; closing the dialog counts as `cancel`, which Enter presses too unless another is `preferred`. `over` closes it as `cancel`. */
  async ask(options: AskOptions & { readonly preferred?: number }, over?: AbortSignal): Promise<number> {
    const window = this.windowOf(options.windowId);
    const asked = {
      type: options.kind ?? ('question' as const),
      message: options.message,
      ...(options.detail === undefined ? {} : { detail: options.detail }),
      buttons: [...options.buttons],
      defaultId: options.preferred ?? options.cancel,
      cancelId: options.cancel,
      noLink: true,
      ...(over === undefined ? {} : { signal: over }),
    };
    const { response } = window === null ? await dialog.showMessageBox(asked) : await dialog.showMessageBox(window, asked);
    return response;
  }

  private windowOf(windowId: number | undefined): BrowserWindow | null {
    const contents = windowId === undefined ? undefined : webContents.fromId(windowId);
    const window = (contents === undefined ? null : BrowserWindow.fromWebContents(contents)) ?? this.mainWindow();
    return window === null || window.isDestroyed() ? null : window;
  }
}

function openDialogOptions(options: PickFileOptions): OpenDialogOptions {
  const properties: NonNullable<OpenDialogOptions['properties']> = options.kind === 'folder' ? ['openDirectory', 'createDirectory'] : ['openFile'];
  return {
    properties: options.multiple === true ? [...properties, 'multiSelections'] : properties,
    ...(options.title === undefined ? {} : { title: options.title }),
    ...(options.startIn === undefined || options.startIn === '' ? {} : { defaultPath: options.startIn }),
    ...(options.filters === undefined ? {} : { filters: options.filters.map(({ name, extensions }) => ({ name, extensions: [...extensions] })) }),
  };
}
