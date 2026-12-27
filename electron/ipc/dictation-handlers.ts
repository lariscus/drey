import { ipcMain, type IpcMainInvokeEvent, type WebContents } from 'electron';
import { IPC_CHANNELS, type DictationOutcome, type MicrophoneAccess } from '../../shared/ipc-api';
import { startWindowsDictation, type ExecFileLike } from '../os-dictation';

export interface DictationHandlerDeps {
  readonly platform: NodeJS.Platform;
  readonly run: ExecFileLike;
  readonly mainPage: () => WebContents | null;
  /** Lets the main window's page open the microphone, or no longer. */
  readonly listen: (on: boolean) => void;
  /** Whether the system lets Drey use the microphone. */
  readonly systemAllows: () => boolean;
}

/** Dictation IPC: the press behind every desktop microphone button (req-876), and the microphone for a plugin's recognition (ADR-0182). */
export function registerDictationHandlers({ platform, run, mainPage, listen, systemAllows }: DictationHandlerDeps): void {
  ipcMain.handle(IPC_CHANNELS.dictationStart, (): Promise<DictationOutcome> => startWindowsDictation(platform, run));
  ipcMain.handle(IPC_CHANNELS.dictationMicrophone, (event: IpcMainInvokeEvent, open: unknown): MicrophoneAccess => {
    if (event.sender !== mainPage()) {
      return 'forbidden';
    }
    const allowed = open === true && systemAllows();
    listen(allowed);
    return open === true && !allowed ? 'forbidden' : 'allowed';
  });
}
