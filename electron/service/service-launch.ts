import { promises as fsp } from 'node:fs';
import { homedir } from 'node:os';
import { autostartOwner, type AutostartOwner } from '../../packages/drey-service/src/autostart-owner';
import { serviceLaunchCommand, setAutostart, spawnService, type LaunchTarget } from '../../packages/drey-service/src/launch';
import { usualPluginsFolder } from '../../packages/drey-service/src/plugin-folders';
import { inOrder } from './service-build';
import type { DreyServicePart } from './service-types';

/** How this Drey starts the service. */
export interface ServiceLaunch {
  /** Starts the process; its id, null when the system gave none. */
  spawn(parts: readonly DreyServicePart[], vault: string | null): Promise<number | null>;
  /** Start with Windows, for a time when no service runs to switch it itself. */
  autostart(on: boolean, parts: readonly DreyServicePart[]): Promise<void>;
  /** Whose start with Windows is registered: Dreys of one user share the service's home. */
  autostartOwner(): Promise<AutostartOwner>;
}

export class ProcessLaunch implements ServiceLaunch {
  constructor(
    private readonly home: string,
    /** The built entry of the service. */
    private readonly entry: string,
    /** Where this Drey keeps its installed plugins. */
    private readonly plugins: string,
  ) {}

  async spawn(parts: readonly DreyServicePart[], vault: string | null): Promise<number | null> {
    await fsp.mkdir(this.home, { recursive: true });
    return spawnService(serviceLaunchCommand(this.target(parts, vault)), this.home);
  }

  async autostart(on: boolean, parts: readonly DreyServicePart[]): Promise<void> {
    // Without a part there is nothing to start; the service writes the entry itself once it has one.
    if (process.platform === 'win32' && !(on && parts.length === 0)) {
      await fsp.mkdir(this.home, { recursive: true });
      await setAutostart(on, this.target(parts, null));
    }
  }

  async autostartOwner(): Promise<AutostartOwner> {
    return process.platform === 'win32' ? autostartOwner(this.target([], null)) : 'none';
  }

  /** The command's parts; a Drey with a data folder of its own says where its plugins are. */
  target(parts: readonly DreyServicePart[], vaultPath: string | null): LaunchTarget {
    return {
      entry: this.entry,
      home: this.home,
      vaultPath,
      plugins: this.plugins.toLowerCase() === usualPluginsFolder({ home: homedir() }).toLowerCase() ? null : this.plugins,
      parts: inOrder(parts).flatMap(({ id, entry }) => (entry === null ? [] : [{ id, entry }])),
    };
  }
}
