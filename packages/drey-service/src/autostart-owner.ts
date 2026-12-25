import { promises as fsp } from 'node:fs';
import * as path from 'node:path';
import { AUTOSTART_LAUNCHER, type LaunchTarget } from './launch';

/**
 * Whose start with Windows is registered. `ours`: it starts the service of this Drey. `gone`: what it starts is no
 * longer on the disk. `other`: it starts the service of another Drey, which has the same home. `none`: there is none.
 */
export type AutostartOwner = 'ours' | 'other' | 'gone' | 'none';

interface LaunchedFiles {
  readonly entry: string;
  /** Drey's program, of a service that runs from a copy. */
  readonly app: string | null;
  readonly plugins: string | null;
  readonly parts: readonly string[];
}

/** Reads the launcher in the home. A Drey is told by its own service entry, or by its program when the service runs from a copy, and by its plugins folder. */
export async function autostartOwner(target: Pick<LaunchTarget, 'entry' | 'home' | 'plugins' | 'app'>): Promise<AutostartOwner> {
  let script: string;
  try {
    script = await fsp.readFile(path.join(target.home, AUTOSTART_LAUNCHER), 'utf16le');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return 'none';
    }
    throw error;
  }
  const launched = launchedFiles(script);
  if (launched === null) {
    return 'other';
  }
  const own = launched.app === null ? samePath(launched.entry, target.entry) : samePath(launched.app, target.app ?? null);
  if (own && samePath(launched.plugins, target.plugins ?? null)) {
    return 'ours';
  }
  return (await isGone(launched)) ? 'gone' : 'other';
}

/** The files the launcher's command names (`autostartLauncherScript`); null for a script of another form. */
function launchedFiles(script: string): LaunchedFiles | null {
  const line = script.split(/\r?\n/).find((one) => one.startsWith('shell.Run ')) ?? '';
  const [, entry, ...args] = [...line.matchAll(/"""([^"]*)"""/g)].map((match) => match[1]!);
  if (entry === undefined) {
    return null;
  }
  const valuesOf = (flag: string): string[] => args.flatMap((arg, at) => (arg === flag && args[at + 1] !== undefined ? [args[at + 1]!] : []));
  const sources = valuesOf('--part-from');
  return { entry, app: valuesOf('--app')[0] ?? null, plugins: valuesOf('--plugins')[0] ?? null, parts: (sources.length > 0 ? sources : valuesOf('--part')).map((part) => part.slice(part.indexOf('=') + 1)) };
}

/** Without its entry, without its Drey, or without a single one of its parts, the service cannot run. */
async function isGone({ entry, app, parts }: LaunchedFiles): Promise<boolean> {
  return (await isMissing(entry)) || (app !== null && (await isMissing(app))) || (parts.length > 0 && (await Promise.all(parts.map(isMissing))).every(Boolean));
}

/** A drive that is not there at the moment says nothing about its files, nor does a file that may not be looked at. */
async function isMissing(file: string): Promise<boolean> {
  return (await codeOf(file)) === 'ENOENT' && (await codeOf(path.parse(file).root)) === null;
}

const codeOf = (file: string): Promise<string | null> => fsp.stat(file).then(() => null, (error: NodeJS.ErrnoException) => error.code ?? '');

function samePath(one: string | null, other: string | null): boolean {
  return one === null || other === null ? one === other : path.resolve(one).toLowerCase() === path.resolve(other).toLowerCase();
}
