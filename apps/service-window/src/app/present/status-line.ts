/** The Components tab's status line (board 8a): one line of what the service is doing. */
import type { I18n } from '../../../../../shared/i18n';
import type { ServiceSnapshot } from '../../../../../shared/service-window/contract';
import { clock, joinParts } from './format';

export interface StatusLineVm {
  readonly running: boolean;
  readonly text: string;
}

/** Null snapshot (the bridge rejected, the service is gone) reads as stopped. */
export function statusLine(i18n: I18n, snapshot: ServiceSnapshot | null): StatusLineVm {
  if (snapshot === null || !snapshot.running) {
    return { running: false, text: i18n.t('service_window.status.stopped') };
  }
  return {
    running: true,
    text: joinParts([
      snapshot.startedAt === null ? null : i18n.t('service_window.status.since', { time: clock(snapshot.startedAt) }),
      snapshot.pid === null ? null : i18n.t('service_window.status.pid', { pid: snapshot.pid }),
      i18n.t('service_window.status.components', { count: snapshot.components.length }),
      i18n.t('service_window.status.runs_live', { count: snapshot.liveRuns }),
    ]),
  };
}
