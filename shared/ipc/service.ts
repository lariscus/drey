/**
 * IPC contract, Drey Service part (`shared/ipc-api.ts` is the barrel): Settings, Background service reads and changes
 * the owner's preferences for the service, its state, and starts, restarts or stops it.
 */
import type { ServiceControlReply, ServiceControlRequest, ServicePrefs, ServicePrefsReply, ServiceStatusReply } from '../service-settings';

export type { ServiceControlReply, ServiceControlRequest, ServicePrefs, ServicePrefsReply, ServiceStatusReply } from '../service-settings';

export interface ServiceIpc {
  serviceStatus(): Promise<ServiceStatusReply>;
  /** Rejects while the service's settings file cannot be read. */
  servicePrefs(): Promise<ServicePrefs>;
  /** Stores what is valid in the change; answers what holds after it, and why the change was not stored. */
  setServicePrefs(change: Partial<ServicePrefs>): Promise<ServicePrefsReply>;
  controlService(request: ServiceControlRequest): Promise<ServiceControlReply>;
  openServiceLogs(): Promise<void>;
}
