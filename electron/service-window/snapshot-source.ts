/** Board 8a's whole picture at one moment (req-165): the service's status, what its parts show, their sessions, the local model. */
import type { ServiceSnapshot } from '../../shared/service-window/contract';
import type { LocalModelProbe } from './local-model-probe';
import type { PartLooks } from './part-looks';
import type { ServiceCalls } from './service-calls';
import { componentsOf, failedPartsOf, isLive } from './snapshot-map';

const obj = (value: unknown): Record<string, unknown> => (typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {});

export class SnapshotSource {
  constructor(
    private readonly calls: ServiceCalls,
    private readonly model: LocalModelProbe,
    private readonly looks: PartLooks,
  ) {}

  async snapshot(): Promise<ServiceSnapshot> {
    const [status, runs, views, model] = await Promise.all([this.calls.status(), this.calls.runs(), this.calls.views(), this.model.facts()]);
    const settings = obj(status?.['settings']);
    const { components, blocks, sessions } = this.looks.shown(status === null ? null : componentsOf(status), views);
    return {
      running: status !== null,
      pid: typeof status?.['pid'] === 'number' ? status['pid'] : null,
      startedAt: typeof status?.['startedAt'] === 'string' ? status['startedAt'] : null,
      components,
      failedParts: failedPartsOf(status ?? {}),
      liveRuns: runs.filter(isLive).length,
      blocks,
      sessions,
      model,
      autostart: settings['enabled'] === true && settings['autostart'] === true,
    };
  }

  /** Whether the tray icon is wanted (`service.trayIcon`); null while no service answers. */
  async trayWanted(): Promise<boolean | null> {
    const status = await this.calls.status();
    if (status === null) {
      return null;
    }
    return obj(status['settings'])['trayIcon'] !== false;
  }
}
