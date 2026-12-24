/**
 * IPC contract, dictation part (req-876) (`shared/ipc-api.ts` is the barrel).
 *
 * Desktop dictation is the operating system's: main presses Windows voice
 * typing (Win+H), which types into whatever field has the focus. Drey hears
 * and sends nothing itself; the renderer focuses its field, then calls this.
 */

import type { DictationOutcome } from '../plugin-api/dictation';

export type { DictationOutcome } from '../plugin-api/dictation';

/** Starting the OS's voice typing through the main process. */
export interface DictationIpc {
  /** One Win+H press. Refuses off Windows. */
  startDictation(): Promise<DictationOutcome>;
}
