/**
 * Drey Service's command line (req-164, ADR-0092): the one background process shipped with Drey. Started by Drey when
 * no service is running (`launch.ts`), at Windows log-in when the owner switched that on, by its own atomic restart,
 * or by hand:
 *
 *   <entry> [--vault <vault>] [--home <dir>]           run the service
 *   <entry> --part <id>=<file>                          also run the part this file exports (once for each part)
 *   <entry> --plugins <dir>                             Drey's plugins folder, for a Drey with a data folder of its own
 *   <entry> --drey <dir>                                Drey's app folder, for a service outside it
 *   <entry> --app <file>                                Drey's program, for a service that runs from a copy of it
 *   <entry> --part-from <id>=<file>                     the plugin's file a copied part was made from
 *   <entry> --version                                   the version and build stamp
 *   <entry> --status                                    the components, from service.lock + /status
 *   <entry> --stop                                      ask a running service to leave
 *   <entry> --autostart on|off|status                   start with Windows (opt-in; on also enables the service)
 *
 * The home is `~/.drey-engine` (the integrator's ruling of 2026-11-08). This module starts nothing by itself: an entry
 * calls {@link startServiceProgram} with what it brings.
 */
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import * as path from 'node:path';
import { keepOwnComputerDirect } from '../../../shared/node/own-computer-direct';
import { searchProgramsOnPathOnly } from '../../../shared/node/program-search';
import type { ServicePart } from '../../../shared/plugin-api/service-part';
import { buildStamp, type StampedCode } from './build-stamp';
import { liveHomeOf } from './live-home';
import { loadParts } from './load-parts';
import { pluginFoldersOf } from './plugin-folders';
import { copiedPartsFolder } from './runtime/runtime-folders';
import { parseServiceArgs, type CliOptions } from './service-args';
import { runService } from './service-boot';
import { autostartCommand, statusCommand, stopCommand } from './service-commands';

export { parseServiceArgs, type CliOptions } from './service-args';
export { formatStatus } from './service-commands';
export { SERVICE_IDLE_KEY, SERVICE_VAULT_KEY } from './shell-keys';

/** What an entry brings. */
export interface ServiceProgram {
  /** The entry's own built file: started again after a restart and at log-in. */
  readonly entry: string;
  /** The parts built into the entry, before those of `--part`. */
  readonly parts: readonly ServicePart[];
  /** The compiled code of Drey this entry belongs to: a plugin's part may come from there or from Drey's plugin folders. */
  readonly build: string;
  /** The JSON file whose `version` the service names. */
  readonly versionFile: string;
  /** Drey's app folder when `--drey` does not say it. */
  readonly drey: string | null;
}

function versionIn(file: string): string {
  try {
    return (JSON.parse(readFileSync(file, 'utf8')) as { version?: string }).version ?? 'unknown';
  } catch {
    return 'unknown';
  }
}

/**
 * req-1012: a service that runs from a build of the live home but was not started with its mark (a start
 * at Windows sign-in) takes the mark from its folder, so the programs its parts start keep out of the live home as well.
 */
function markLiveHome(drey: string | null): void {
  const home = liveHomeOf(process.env, drey, (dir) => existsSync(path.join(dir, 'live.json')));
  if (home !== null) {
    process.env['DREY_LIVE_HOME'] = home;
  }
}

/** The part's code and the shipped folders whose change is a new build. */
export function stampedCodeOf(part: Pick<ServicePart, 'shipped'>, entry: string): StampedCode {
  const { shipped } = part;
  return { entry, folders: shipped === undefined ? [] : shipped.stamped.map((name) => path.join(shipped.folder, name)) };
}

export async function runServiceProgram(opts: CliOptions, program: ServiceProgram): Promise<number> {
  const out = (line: string): void => console.log(line);
  if (opts.command === 'status') {
    return statusCommand(opts, out);
  }
  if (opts.command === 'stop') {
    return stopCommand(opts, out);
  }
  if (opts.command === 'autostart') {
    return autostartCommand(opts, program.entry, out);
  }
  const copies = copiedPartsFolder(opts.home);
  const { loaded, failed } = loadParts(opts.parts, { folders: [...pluginFoldersOf(program.build, opts.plugins, { home: homedir() }), ...(copies === null ? [] : [copies])] });
  const code = [{ entry: program.entry }, ...program.parts.map((part) => stampedCodeOf(part, program.entry)), ...loaded.map(({ part, entry }) => ({ ...stampedCodeOf(part, entry), ofPlugin: true as const })), ...failed.filter(({ entry }) => entry !== '').map(({ entry }) => ({ entry, ofPlugin: true as const }))];
  const build = await buildStamp(code).catch(() => 'unknown');
  if (opts.command === 'version') {
    out(`Drey Service ${versionIn(opts.drey === null ? program.versionFile : path.join(opts.drey, 'package.json'))} (build ${build})`);
    return 0;
  }
  const drey = opts.drey ?? program.drey;
  markLiveHome(drey);
  return runService(opts, { entry: program.entry, drey, build, parts: [...program.parts, ...loaded.map(({ part }) => part)], unloaded: failed }, out);
}

/** The process: runs the command line and leaves with its code, or stays while the service runs. */
export function startServiceProgram(program: ServiceProgram, argv: readonly string[] = process.argv.slice(2)): void {
  searchProgramsOnPathOnly();
  keepOwnComputerDirect();
  runServiceProgram(parseServiceArgs(argv), program).then(
    (code) => {
      if (code >= 0) {
        process.exit(code);
      }
      // -1: the service runs; its listeners keep the process alive.
    },
    (error: unknown) => {
      console.error(`Drey Service failed to start: ${error instanceof Error ? error.message : String(error)}`);
      process.exit(1);
    },
  );
}
