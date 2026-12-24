import { Injectable } from '@angular/core';
import {
  SERVICE_STOPPED,
  type ServiceControlReply,
  type ServiceControlRequest,
  type ServicePrefs,
  type ServiceStatusReply,
} from '../../../../shared/service-settings';

/**
 * The Background service page's seam to Drey Service (req-165): Drey's main process starts, adopts and asks it
 * (`electron/service/`). A call that fails leaves the page with the service as not running and the defaults, disabled:
 * nothing is guessed.
 */
@Injectable({ providedIn: 'root' })
export class ServiceClient {
  private get api(): NonNullable<typeof window.dreyApi> {
    const api = window.dreyApi;
    if (api?.serviceStatus === undefined) {
      throw new Error('no-bridge');
    }
    return api;
  }

  async status(): Promise<ServiceStatusReply> {
    try {
      return await this.api.serviceStatus();
    } catch {
      return SERVICE_STOPPED;
    }
  }

  /** The stored preferences, or `null` while they cannot be read (the page draws its defaults, disabled). */
  async prefs(): Promise<ServicePrefs | null> {
    try {
      return await this.api.servicePrefs();
    } catch {
      return null;
    }
  }

  async setPrefs(patch: Partial<ServicePrefs>): Promise<{ readonly prefs: ServicePrefs | null; readonly error: string | null }> {
    try {
      return await this.api.setServicePrefs(patch);
    } catch (error) {
      return { prefs: await this.prefs(), error: error instanceof Error ? error.message : String(error) };
    }
  }

  async control(request: ServiceControlRequest): Promise<ServiceControlReply> {
    try {
      return await this.api.controlService(request);
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  }

  async openLogFolder(): Promise<void> {
    try {
      await this.api.openServiceLogs();
    } catch {
      // the folder is not there: nothing to open
    }
  }
}
