/**
 * Whether this Drey is new enough for a plugin: the one judgement discovery and installer share
 * (`requires` of the manifest, the rule is in `shared/plugin-api/versions.ts`).
 */
import { i18n } from '../../shared/i18n';
import { PLUGIN_API_VERSION, type PluginManifest } from '../../shared/plugin-api';

/** What this Drey offers. */
export interface HostVersions {
  readonly sdk: { readonly major: number; readonly minor: number };
  /** Drey's own version, such as `0.9.1`. A pre-release counts as the release it leads to. */
  readonly drey: string;
}

/** The versions of the running Drey. */
export function hostVersions(drey: string): HostVersions {
  return { sdk: PLUGIN_API_VERSION, drey };
}

/** Why the plugin cannot run here, as a sentence for the user, or null when it can. */
export function unmetRequirement(manifest: PluginManifest, host: HostVersions): string | null {
  const { name, apiVersion, requires } = manifest;
  const minor = requires === undefined ? 0 : Number(requires.sdk.split('.')[1]);
  const there = `${host.sdk.major}.${host.sdk.minor}`;
  const needed = requires?.sdk ?? `${apiVersion}.0`;
  if (apiVersion < host.sdk.major) {
    return i18n.t('plugins.refused.sdk_old', { name, needed, there });
  }
  if (apiVersion > host.sdk.major || minor > host.sdk.minor) {
    return i18n.t('plugins.refused.sdk_new', { name, needed, there });
  }
  if (requires?.drey !== undefined && isOlder(host.drey, requires.drey)) {
    return i18n.t('plugins.refused.drey', { name, needed: requires.drey, there: host.drey });
  }
  return null;
}

/** The names of the plugins that run on `now` and would not run on `next`. */
export function pluginsStoppedBy(manifests: readonly PluginManifest[], now: HostVersions, next: HostVersions): string[] {
  return manifests
    .filter((manifest) => unmetRequirement(manifest, now) === null && unmetRequirement(manifest, next) !== null)
    .map(({ name }) => name);
}

/** Whether version `a` is older than `b`, part by part; a missing part is 0 and a pre-release suffix does not count. */
function isOlder(a: string, b: string): boolean {
  const parts = (version: string): number[] => version.split(/[-+]/)[0]!.split('.').map(Number);
  const [left, right] = [parts(a), parts(b)];
  for (let i = 0; i < 3; i++) {
    const difference = (left[i] ?? 0) - (right[i] ?? 0);
    if (difference !== 0) {
      return difference < 0;
    }
  }
  return false;
}
