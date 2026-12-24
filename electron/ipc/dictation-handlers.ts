import { ipcMain } from 'electron';
import { IPC_CHANNELS, DictationOutcome } from '../../shared/ipc-api';
import { startWindowsDictation, type ExecFileLike } from '../os-dictation';

export interface DictationHandlerDeps {
  readonly platform: NodeJS.Platform;
  readonly run: ExecFileLike;
}

/** Dictation IPC (req-876): the one press behind every desktop microphone button. */
export function registerDictationHandlers({ platform, run }: DictationHandlerDeps): void {
  ipcMain.handle(IPC_CHANNELS.dictationStart, (): Promise<DictationOutcome> => startWindowsDictation(platform, run));
}
