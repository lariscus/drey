import { Injectable, signal } from '@angular/core';
import { PIA_PLUGIN } from '../../../shared/pia-switch';
import type { PluginInService, PluginInstallResult, PluginListing, PluginUninstallResult } from '../../../shared/ipc-api';

/**
 * What the app knows about its plugins as a list: every discovered plugin
 * with its status, and installing / removing local packages.
 *
 * Kept apart from `PluginHostService` so that Settings → Panels and plugins
 * can show and manage the list without importing the host that loads the
 * plugins — the host imports the settings registry, and the other
 * direction would close a cycle. `PluginHostService` writes `plugins`
 * and hands in the teardown `stopPlugin` runs.
 */
@Injectable({ providedIn: 'root' })
export class PluginCatalogService {
  /** Every discovered plugin with its status; Settings → Panels and plugins reads this. */
  readonly plugins = signal<readonly PluginListing[]>([]);

  /**
   * True once a plugin package was installed or removed this session — the
   * change applies on the next start, so Settings keeps offering a restart
   * until one happens.
   */
  readonly pluginChangePending = signal(false);

  /** What the plugins run in Drey Service, as last looked at. */
  readonly inService = signal<readonly PluginInService[]>([]);

  private readonly stoppedIds = signal<ReadonlySet<string>>(new Set());
  private stopHandler: ((pluginId: string) => Promise<void>) | null = null;

  /**
   * The plugins switched off this session (req-606): their renderer side is torn down
   * at once, their main side runs until the next start (ADR-0044's restart to apply).
   */
  readonly stopped = this.stoppedIds.asReadonly();

  /** The host's renderer teardown for one plugin -- `PluginHostService` hands it in. */
  setStopHandler(handler: (pluginId: string) => Promise<void>): void {
    this.stopHandler = handler;
  }

  /** Takes a switched-off plugin's UI away now: every renderer contribution leaves. Pia follows her switch by herself (ADR-0219). */
  async stopPlugin(pluginId: string): Promise<void> {
    if (pluginId === PIA_PLUGIN || this.stoppedIds().has(pluginId)) {
      return;
    }
    this.stoppedIds.update((ids) => new Set(ids).add(pluginId));
    await this.stopHandler?.(pluginId);
  }

  /** A plugin can have Drey install another one, so Settings asks main too. */
  async lookForChanges(): Promise<void> {
    if ((await window.dreyApi?.isPluginChangePending?.()) === true) {
      this.pluginChangePending.set(true);
    }
  }

  /** Looks anew; the last answer stands until then, and when there is none. */
  async lookInService(): Promise<void> {
    try {
      this.inService.set((await window.dreyApi?.pluginsInService?.()) ?? []);
    } catch {
      // Drey ends, or the service does not answer: what was known stays.
    }
  }

  /**
   * Whether a plugin's switch says something the running app does not do yet: the
   * state it started with differs from `enabled`, or it was torn down this session
   * (switching it back on needs a start too). Reactive.
   */
  needsRestart(pluginId: string, enabled: boolean): boolean {
    const descriptor = this.plugins().find((p) => p.id === pluginId);
    if (descriptor === undefined || pluginId === PIA_PLUGIN) {
      return false;
    }
    const startedOn = descriptor.status !== 'disabled';
    return startedOn !== enabled || this.stoppedIds().has(pluginId);
  }

  /** Native .zip pick + install; null when the pick was cancelled. */
  async installPluginFromFile(): Promise<PluginInstallResult | null> {
    const picked = await window.dreyApi.pickPluginPackage();
    if (picked === null) {
      return null;
    }
    const result = await window.dreyApi.installPluginPackage(picked);
    if (result.status === 'installed') {
      this.pluginChangePending.set(true);
    }
    return result;
  }

  /** Removes a user-installed plugin (the caller confirms first). */
  async removePlugin(pluginId: string): Promise<PluginUninstallResult> {
    const result = await window.dreyApi.uninstallPlugin(pluginId);
    if (result.status === 'removed') {
      this.pluginChangePending.set(true);
    }
    return result;
  }

  /** Graceful restart (dirty tabs still get their exit prompt). */
  relaunchApp(): void {
    void window.dreyApi.relaunchApp();
  }
}
