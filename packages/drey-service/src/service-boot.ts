/**
 * Running Drey Service (req-164): one service per home (`service.lock` plus a boot claim, `service.starting`, so two
 * Dreys starting at once cannot start two), then the host with its real seams: the registry for start with Windows,
 * the successor of an atomic restart and the window process of the tray (req-165).
 */
import { promises as fsp } from 'node:fs';
import * as path from 'node:path';
import type { ServicePart } from '../../../shared/plugin-api/service-part';
import { secretsOf } from './config-secrets';
import { releaseBoot, whyNotStart } from './boot-claim';
import { FileConfigStore } from './file-config';
import { isBareElectron, serviceLaunchCommand, setAutostart, spawnService, spawnWindow, windowLaunchCommand } from './launch';
import { leaveWithNothing } from './nothing-to-run';
import type { FailedPart } from './part-start';
import { RuntimeCleaning } from './runtime/runtime-cleaning';
import { versionOf } from './runtime/runtime-folders';
import { RuntimeUsers } from './runtime/runtime-users';
import type { CliOptions } from './service-args';
import { ServiceHost } from './service-host';
import { SERVICE_IDLE_KEY, SERVICE_VAULT_KEY } from './shell-keys';
import { serviceIdleMsOf } from './sleep';
import { StartOutput } from './start-output';
import type { WindowSpawn } from './window-processes';

/** `off` keeps the service from starting a tray process (the e2e fixtures set it). */
export const SERVICE_TRAY_ENV = 'DREY_SERVICE_TRAY';

export interface BootInput {
  /** The built file this process was started with. */
  readonly entry: string;
  /** Drey's app folder; null when nobody named it. */
  readonly drey: string | null;
  readonly build: string;
  readonly parts: readonly ServicePart[];
  /** The parts whose file did not load. */
  readonly unloaded: readonly FailedPart[];
}

function windowSpawn(boot: BootInput, { home, app }: CliOptions): WindowSpawn | undefined {
  // A bare electron.exe without Drey's folder would open Electron's own start page.
  const execPath = app ?? process.execPath;
  if (process.env[SERVICE_TRAY_ENV] === 'off' || (boot.drey === null && isBareElectron(execPath))) {
    return undefined;
  }
  return (mode) => spawnWindow(windowLaunchCommand({ appRoot: boot.drey, home, servicePid: process.pid, mode, execPath }));
}

/**
 * D-248: before the first write of a start, under the boot claim: a crashed write's temp file of an older version may
 * hold a key, then the file itself; from here on the store reads a file without a key.
 */
async function removeOldKeys(config: FileConfigStore, out: (line: string) => void): Promise<void> {
  const leftovers = await config.removeLeftoverTemps();
  if (leftovers > 0) {
    out(`removed ${leftovers} temp file(s) a crashed write of config.json left behind`);
  }
  if (await config.dropStoredSecrets()) {
    out('config.json held a model connection key from an older version; it was removed (Drey pushes it again)');
  }
}

/** Runs the service; resolves -1 while it runs, or the exit code of a start that did not happen. */
export async function runService(opts: CliOptions, boot: BootInput, out: (line: string) => void): Promise<number> {
  await fsp.mkdir(opts.home, { recursive: true });
  const why = await whyNotStart(opts.home);
  if (why !== null) {
    out(why);
    return 0;
  }
  try {
    if (boot.parts.length === 0) {
      const endAutostart = process.platform === 'win32' ? () => setAutostart(false, { entry: boot.entry, home: opts.home, vaultPath: null }) : null;
      await leaveWithNothing({ home: opts.home, missing: boot.unloaded, endAutostart, out });
      return 0;
    }
    const config = new FileConfigStore(path.join(opts.home, 'config.json'), secretsOf(boot.parts));
    await removeOldKeys(config, out);
    const vault = opts.vault ?? (await config.get<string>(SERVICE_VAULT_KEY)) ?? null;
    const parts = boot.parts.filter((part) => vault !== null || part.needsVault !== true);
    if (parts.length === 0) {
      console.error('usage: --vault <folder>: no folder given and none remembered from an earlier start');
      return 2;
    }
    const idle = boot.parts.filter((part) => !parts.includes(part)).map(({ id }) => ({ id, reason: 'it needs a folder, and none is given or remembered' }));
    if (vault !== null) {
      await config.set(SERVICE_VAULT_KEY, vault);
    }
    await startHost(opts, { ...boot, parts, unloaded: [...boot.unloaded, ...idle] }, { vault, config, out });
    return -1;
  } finally {
    releaseBoot(opts.home);
  }
}

async function startHost(opts: CliOptions, boot: BootInput, run: { vault: string | null; config: FileConfigStore; out: (line: string) => void }): Promise<void> {
  const self = { entry: boot.entry, home: opts.home, drey: opts.drey, plugins: opts.plugins, app: opts.app };
  let named = opts.parts;
  const spawn = windowSpawn(boot, opts);
  const output = new StartOutput(run.out);
  const users = new RuntimeUsers(opts.home, undefined, opts.app);
  const host = await ServiceHost.start({
    home: opts.home,
    vaultPath: run.vault,
    config: run.config,
    runtimeUsers: users,
    parts: boot.parts,
    unloadedParts: boot.unloaded,
    partFiles: Object.fromEntries(opts.parts.map(({ id, entry, from }) => [id, from ?? entry])),
    partEnded: (id) => (named = named.filter((part) => part.id !== id)),
    build: boot.build,
    idleMs: opts.idleMs ?? serviceIdleMsOf(await run.config.get<unknown>(SERVICE_IDLE_KEY)),
    idleFromSettings: opts.idleMs === null,
    exit: (code) => process.exit(code),
    stdout: (line) => output.write(line),
    applyAutostart: (on) => (process.platform === 'win32' ? setAutostart(on, { ...self, parts: named, vaultPath: null }) : Promise.resolve()),
    respawn: () => {
      spawnService(serviceLaunchCommand({ ...self, parts: named, vaultPath: run.vault }), opts.home);
    },
    ...(spawn === undefined ? {} : { spawnWindow: spawn }),
  });
  output.startOver();
  if (versionOf(opts.home, boot.entry) !== null) {
    void new RuntimeCleaning({ home: opts.home, users, log: (message) => host.log('service', message) }).keep([process.execPath, boot.entry, ...opts.parts.map(({ entry }) => entry)]);
  }
  const quit = (): void => void host.shutdown({ handover: false });
  process.on('SIGINT', quit);
  process.on('SIGTERM', quit);
}
