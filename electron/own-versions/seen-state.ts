import type { PluginManifest } from '../../shared/plugin-api';
import { UnreadableError } from './version-files';
import { plainSetup, type Setup, type SetupPlugin, type VersionState } from './setup';

export interface Seen {
  /** The version of the running Drey. */
  readonly drey: string;
  /** The plugins on the disk that could be read. */
  readonly manifests: readonly PluginManifest[];
  /** Whether a plugin is there, read or not. */
  readonly isInstalled: (id: string) => Promise<boolean>;
  readonly now: () => Date;
}

/** What is noted, corrected by what is there: another way of installing may have changed it. Nothing is written; the same object comes back when the note is right. */
export async function seenState(noted: VersionState | null, seen: Seen): Promise<VersionState> {
  const { drey, manifests, now } = seen;
  if (noted === null) {
    const running = plainSetup(drey, {}, now());
    return { running, worked: running, left: [], problem: null, unreported: null };
  }
  const { running, worked } = noted;
  for (const id of Object.keys(running.plugins)) {
    if (!manifests.some((manifest) => manifest.id === id) && (await seen.isInstalled(id))) {
      throw new UnreadableError(id, 'the plugin is there and was not read');
    }
  }
  const isThis = (setup: Setup): boolean => setup.drey === drey && Object.entries(setup.plugins).every(([id, { version }]) => manifests.some((manifest) => manifest.id === id && manifest.version === version));
  if (isThis(running)) {
    return noted;
  }
  const plugins = Object.keys(running.plugins).flatMap((id) => installedAs(manifests, id));
  return { ...noted, running: isThis(worked) ? worked : plainSetup(drey, Object.fromEntries(plugins), now()) };
}

export function installedAs(manifests: readonly PluginManifest[], id: string): readonly (readonly [string, SetupPlugin])[] {
  const manifest = manifests.find((one) => one.id === id);
  return manifest === undefined ? [] : [[id, { name: manifest.name, version: manifest.version, hash: null }]];
}
