/**
 * Plugin discovery: find `plugin.json` folders, validate, dedupe, and
 * resolve enable state. Pure fs + config reads — no code is imported here
 * (`PluginHost` activates).
 *
 * Roots (ADR-0044):
 * - built-ins: `<dist-electron>/plugins/<id>/`, shipped with the app,
 *   treated identically to user plugins everywhere else;
 * - user-installed: `<userData>/plugins/<id>/`;
 * - development: `DREY_EXTRA_PLUGIN_DIR` (one extra root, e.g. a checkout's
 *   build or an e2e fixture).
 *
 * Two plugins with one id: the development folder wins, because it was named
 * for this start; an installed plugin never replaces a built-in one. Both are
 * logged, and Settings marks a plugin of the development folder.
 *
 * A folder whose manifest is invalid, or whose folder name disagrees with
 * the manifest id, is skipped, logged and reported — discovery never throws.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  PLUGIN_ID_PATTERN,
  pluginEnabled,
  validateManifest,
  type PluginManifest,
  type PluginStatus,
} from '../../shared/plugin-api';
import type { PluginsConfig } from '../../shared/config/schema';
import { hostVersions, unmetRequirement } from './plugin-requirements';

/** A plugin that survived discovery. `rootDir` holds `plugin.json` + entries. */
export interface DiscoveredPlugin {
  readonly manifest: PluginManifest;
  readonly rootDir: string;
  /** True when it came from the bundled root (not user-installed). */
  readonly builtin: boolean;
  /** True when it came from the development folder. */
  readonly development: boolean;
  /** True when it stands in for a bundled plugin of the same id. */
  readonly replacesBuiltin: boolean;
  readonly status: PluginStatus;
  /** Quarantine reason for `incompatible` / `failed`; unset otherwise. */
  readonly error?: string;
}

/** A manifest entry path must stay inside the plugin root: relative, POSIX, no `..`. */
export function isSafeEntryPath(value: string): boolean {
  if (value === '' || value.startsWith('/') || value.startsWith('\\')) {
    return false;
  }
  if (/^[a-zA-Z]:/.test(value)) {
    return false;
  }
  const segments = value.split(/[/\\]/);
  return segments.every((s) => s !== '' && s !== '.' && s !== '..');
}

export interface DiscoveryInput {
  /** Absolute path of the bundled plugins root (`<dist-electron>/plugins`). */
  readonly builtinRoot: string;
  /** Absolute path of `<userData>/plugins`. */
  readonly userRoot: string;
  /** Extra dev/test root, or null. */
  readonly extraRoot: string | null;
  readonly pluginsConfig: PluginsConfig;
  /** The version of this Drey, for `requires.drey`. */
  readonly dreyVersion: string;
  readonly log: (message: string) => void;
  /** A folder that may hold a plugin and could not be read or used: what is known of the plugins is not all there is. */
  readonly onSkipped?: (folder: string) => void;
}

/**
 * Scan the roots and return the discovered plugins in stable (root, then
 * folder-name) order; a development plugin takes the place of the one it replaces.
 */
export async function discoverPlugins(input: DiscoveryInput): Promise<DiscoveredPlugin[]> {
  const byId = new Map<string, DiscoveredPlugin>();
  const skip = (folder: string, message: string): void => {
    input.log(message);
    input.onSkipped?.(folder);
  };
  const roots: Array<{ dir: string; builtin: boolean; development: boolean }> = [
    { dir: input.builtinRoot, builtin: true, development: false },
    { dir: input.userRoot, builtin: false, development: false },
  ];
  if (input.extraRoot !== null && input.extraRoot !== '') {
    roots.push({ dir: input.extraRoot, builtin: false, development: true });
  }

  for (const root of roots) {
    let entries: string[];
    try {
      entries = await fs.promises.readdir(root.dir);
    } catch (error) {
      // Root missing (e.g. no user plugins yet) — normal.
      if (!isMissing(error)) skip(root.dir, `plugin: the folder ${root.dir} could not be read: ${String(error)}`);
      continue;
    }
    // No id begins with a dot: such a folder is the installer's own (`plugin-exchange.ts`).
    for (const folder of entries.filter((name) => !name.startsWith('.')).sort()) {
      const rootDir = path.join(root.dir, folder);
      const loaded = await loadManifest(rootDir, (message) => skip(rootDir, message));
      if (loaded === null) {
        continue;
      }
      const manifest = loaded;
      if (manifest.id !== folder) {
        skip(
          rootDir,
          `plugin: skipping ${rootDir} — manifest id "${manifest.id}" does not match folder name "${folder}"`,
        );
        continue;
      }
      const existing = byId.get(manifest.id);
      if (existing !== undefined && !root.development) {
        input.log(
          `plugin: duplicate id "${manifest.id}" at ${rootDir} — keeping ${existing.rootDir}`,
        );
        continue;
      }
      if (existing !== undefined) {
        input.log(`plugin: "${manifest.id}" is loaded from the development folder ${rootDir} instead of ${existing.rootDir}`);
      }
      const { builtin, development } = root;
      byId.set(manifest.id, { manifest, rootDir, builtin, development, replacesBuiltin: existing?.builtin === true, status: 'active' });
    }
  }

  // Resolve the gate + enable state in one pass over the survivors.
  const out: DiscoveredPlugin[] = [];
  for (const plugin of byId.values()) {
    if (!pluginEnabled(plugin.manifest, input.pluginsConfig)) {
      out.push({ ...plugin, status: 'disabled' });
      continue;
    }
    const unmet = unmetRequirement(plugin.manifest, hostVersions(input.dreyVersion));
    if (unmet !== null) {
      input.log(`plugin: "${plugin.manifest.id}" is not loaded: ${unmet}`);
      out.push({ ...plugin, status: 'incompatible', error: unmet });
      continue;
    }
    out.push({ ...plugin, status: 'active' });
  }
  return out;
}

/** A path that is not there, or that runs through a file. */
const isMissing = (error: unknown): boolean => ['ENOENT', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code ?? '');

/** Reads + validates `plugin.json` in `rootDir`; null when there is none, or, with a word to `log`, when it is unusable. */
async function loadManifest(rootDir: string, log: (m: string) => void): Promise<PluginManifest | null> {
  const manifestPath = path.join(rootDir, 'plugin.json');
  let raw: string;
  try {
    raw = await fs.promises.readFile(manifestPath, 'utf8');
  } catch (error) {
    // Without a manifest it is no plugin folder — silent, the settings of a removed plugin lie there too.
    if (!isMissing(error)) log(`plugin: ${manifestPath} could not be read: ${String(error)}`);
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    log(`plugin: ${manifestPath} is not valid JSON: ${String(error)}`);
    return null;
  }
  const result = validateManifest(parsed);
  if ('errors' in result) {
    log(`plugin: ${manifestPath} rejected: ${result.errors.join('; ')}`);
    return null;
  }
  for (const entry of [result.manifest.main, ...(result.manifest.css ?? [])]) {
    if (entry !== undefined && !isSafeEntryPath(entry)) {
      log(`plugin: ${manifestPath} has an unsafe entry path "${entry}"`);
      return null;
    }
  }
  if (result.manifest.renderer !== undefined && !isSafeEntryPath(result.manifest.renderer)) {
    log(`plugin: ${manifestPath} has an unsafe renderer path "${result.manifest.renderer}"`);
    return null;
  }
  return result.manifest;
}

/** Guard re-exported for the IPC router's id validation. */
export const pluginIdPattern = PLUGIN_ID_PATTERN;
