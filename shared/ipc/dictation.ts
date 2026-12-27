/**
 * IPC contract, dictation part (req-876) (`shared/ipc-api.ts` is the barrel).
 *
 * The operating system's: main presses Windows voice typing (Win+H), which
 * types into whatever field has the focus; the renderer focuses its field,
 * then calls this. A plugin's: the window opens the microphone, and main says
 * when it may.
 */

import type { DictationOutcome } from '../plugin-api/dictation';

export type { DictationOutcome } from '../plugin-api/dictation';

export type MicrophoneAccess = 'allowed' | 'forbidden';

/** What dictating needs of the main process. */
export interface DictationIpc {
  /** One Win+H press. Refuses off Windows. */
  startDictation(): Promise<DictationOutcome>;
  /**
   * Whether the main window may open the microphone: only between `true` and `false`, so only while somebody
   * dictates with a plugin (ADR-0182). `forbidden`: Windows refuses it to Drey.
   */
  allowMicrophone(open: boolean): Promise<MicrophoneAccess>;
}
