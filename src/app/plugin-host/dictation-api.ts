import type { DictationIpc } from '../../../shared/ipc-api';
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';

/** `api.dictation` (SDK 1.152, req-876): voice typing exists on Windows only, told by the page's user agent. */
export function dictationApi(userAgent: string, bridge: Pick<DictationIpc, 'startDictation'>): DreyPluginApi['dictation'] {
  return {
    available: userAgent.includes('Windows'),
    start: () => bridge.startDictation(),
  };
}
