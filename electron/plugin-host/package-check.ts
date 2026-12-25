/**
 * Whether Drey takes a plugin package: the one judgement of the installer and of the build tool that plugin authors
 * use (`scripts/dev-kit/plugin-tools/plugin-build.mjs`), so what builds is what installs. Each sentence says the rule
 * and an example that is allowed. The texts are judged beside it, by `plugin-catalog.ts`.
 */
import type { PluginInstallResult } from '../../shared/ipc-api';
import { validateManifest, type PluginManifest } from '../../shared/plugin-api';
import { unmetRequirement, type HostVersions } from './plugin-requirements';

export interface PackageProblem {
  readonly reason: Extract<PluginInstallResult, { status: 'error' }>['reason'];
  readonly message: string;
}

/** What a package is judged against. */
export interface PackageHost {
  readonly versions: HostVersions;
  /** Whether Drey itself brings a plugin of this id. */
  isBuiltin(id: string): boolean;
}

/** The manifest of a package, or why there is none; `text` is its `plugin.json`, undefined when it has none. */
export function readManifest(text: string | undefined): { readonly manifest: PluginManifest } | { readonly problem: PackageProblem } {
  if (text === undefined) {
    return { problem: { reason: 'no-manifest', message: 'The package has no plugin.json at the archive root.' } };
  }
  const invalid = (message: string): { problem: PackageProblem } => ({ problem: { reason: 'invalid-manifest', message } });
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    return invalid(`plugin.json is not valid JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
  const validated = validateManifest(raw);
  return 'errors' in validated ? invalid(`plugin.json is invalid: ${validated.errors.join('; ')}`) : validated;
}

/** Everything that keeps a package with this manifest and these `files` (forward slashes, seen from `plugin.json`) out. */
export function packageProblems(manifest: PluginManifest, files: ReadonlySet<string>, host: PackageHost): PackageProblem[] {
  const unmet = unmetRequirement(manifest, host.versions);
  const missing = [manifest.main, manifest.renderer, ...(manifest.css ?? [])].filter((file) => file !== undefined && !files.has(file));
  return [
    ...(unmet === null ? [] : [{ reason: 'api-version' as const, message: unmet }]),
    ...missing.map((file) => ({
      reason: 'missing-entry' as const,
      message: `plugin.json names "${file}", which is not in the package. "main", "renderer" and "css" name built files as seen from plugin.json, such as "renderer/index.js".`,
    })),
    ...(host.isBuiltin(manifest.id)
      ? [{ reason: 'builtin-collision' as const, message: `"${manifest.id}" is a built-in plugin of this Drey and cannot be replaced. A plugin needs an id of its own, such as "my-${manifest.id}".` }]
      : []),
  ];
}
