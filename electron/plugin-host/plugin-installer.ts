/**
 * Local plugin installation from a .zip package: the Settings →
 * Panels and plugins "Install from file…" flow and the matching Remove for
 * user-installed plugins.
 *
 * A package is the zip of a built plugin folder — `plugin.json` at the
 * archive root, exactly the layout `scripts/build-plugins.mjs` emits into
 * `dist-electron/plugins/<id>/` (see plugins/TUTORIAL.md). Install validates
 * the archive against the same rules discovery applies (manifest shape,
 * the versions the plugin needs, safe entry paths), extracts into a staging folder under
 * the user root, checks the texts there against the plugins that are present and
 * exchanges the folder with the old one (`plugin-exchange.ts`), keeping what the
 * plugin and the person saved in it (`plugin-data.ts`). Like `plugins.disabled`, a change applies on
 * the next start — the Settings UI offers a relaunch.
 *
 * The trust model is unchanged from ADR-0044 (in-process, trusted): a
 * plugin package is code the user deliberately picked from their own disk,
 * so there is no signature and no sandbox — but validation refuses
 * everything that could not load anyway (it needs a newer Drey, missing
 * entries) and every archive path that would leave the plugin folder
 * (zip-slip).
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { dialog, shell } from 'electron';
import { refocusRenderer } from '../focus';
import { i18n } from '../../shared/i18n';
import type { PluginHost } from './plugin-host';
import { validateManifest, type PluginManifest } from '../../shared/plugin-api';
import type { PluginInstallResult, PluginUninstallResult } from '../../shared/ipc-api';
import { isSafeEntryPath } from './plugin-discovery';
import { classifyArchivePath, readZipEntries, type ArchiveEntry } from './plugin-archive';
import { carryOver, writeFileList } from './plugin-data';
import { clearLeftovers, exchange, isPackage, settleExchange, stagingFolder, takeOut } from './plugin-exchange';
import { hostVersions, unmetRequirement } from './plugin-requirements';

/** A plugin package is a convenience bundle, not a vendor image — bounded. */
const MAX_ARCHIVE_BYTES = 256 * 1024 * 1024;
const MAX_UNCOMPRESSED_BYTES = 1024 * 1024 * 1024;

export interface PluginInstallerDeps {
  /** `<userData>/plugins` — the user-installed discovery root (ADR-0044). */
  readonly userRoot: string;
  readonly pluginHost: PluginHost;
  /** The version of this Drey, for `requires.drey`. */
  readonly dreyVersion: string;
  readonly log: (message: string, level?: 'info' | 'warn' | 'error') => void;
}

export class PluginInstaller {
  constructor(private readonly deps: PluginInstallerDeps) {}

  /** Native .zip pick; null when the user cancelled. */
  async pickArchive(): Promise<string | null> {
    const result = await dialog.showOpenDialog({
      title: 'Select a plugin package (.zip)',
      properties: ['openFile'],
      filters: [{ name: 'Drey plugin package', extensions: ['zip'] }],
    });
    refocusRenderer();
    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }
    return result.filePaths[0]!;
  }

  /**
   * Validates + installs a package. Never throws — every failure is a typed
   * `{ status: 'error' }` the Settings UI can show as-is.
   */
  async install(zipPath: string): Promise<PluginInstallResult> {
    let archive: Buffer;
    try {
      const stat = await fs.promises.stat(zipPath);
      if (!stat.isFile()) {
        return err('io', `"${path.basename(zipPath)}" is not a file.`);
      }
      if (stat.size > MAX_ARCHIVE_BYTES) {
        return err('too-large', `The package is larger than ${MAX_ARCHIVE_BYTES / 1024 / 1024} MB.`);
      }
      archive = await fs.promises.readFile(zipPath);
    } catch (error) {
      return err('io', `Could not read "${path.basename(zipPath)}": ${asString(error)}`);
    }

    let entries: ArchiveEntry[];
    try {
      entries = [...readZipEntries(archive)];
    } catch (error) {
      return err('not-a-zip', `${path.basename(zipPath)}: ${asString(error)}`);
    }

    // Normalize separators (Windows PowerShell's Compress-Archive writes
    // backslash entry names), drop archive junk (Finder's __MACOSX and
    // resource forks, .DS_Store, stray Node module-type markers) and
    // refuse everything that could leave the plugin folder (zip-slip) or
    // is malformed.
    const usable: ArchiveEntry[] = [];
    for (const entry of entries) {
      const classification = classifyArchivePath(entry.name);
      if (classification === 'unsafe') {
        return err('unsafe-entry', `The package contains an unsafe path: "${entry.name}".`);
      }
      if (classification === 'ok') {
        usable.push({ ...entry, name: entry.name.replace(/\\/g, '/') });
      }
    }
    entries = usable;

    const manifestEntry = entries.find((e) => e.name === 'plugin.json');
    if (manifestEntry === undefined) {
      return err('no-manifest', 'The package has no plugin.json at the archive root.');
    }
    let rawManifest: unknown;
    try {
      rawManifest = JSON.parse(manifestEntry.data.toString('utf8'));
    } catch (error) {
      return err('invalid-manifest', `plugin.json is not valid JSON: ${asString(error)}`);
    }
    const validated = validateManifest(rawManifest);
    if ('errors' in validated) {
      return err('invalid-manifest', `plugin.json is invalid: ${validated.errors.join('; ')}`);
    }
    const manifest: PluginManifest = validated.manifest;

    const unmet = unmetRequirement(manifest, hostVersions(this.deps.dreyVersion));
    if (unmet !== null) {
      return err('api-version', unmet);
    }

    for (const ref of [manifest.main, manifest.renderer, ...(manifest.css ?? [])]) {
      if (ref !== undefined && !entries.some((e) => e.name === ref)) {
        return err('missing-entry', `The package is missing the manifest entry "${ref}".`);
      }
    }

    const discovered = this.deps.pluginHost.pluginById(manifest.id);
    if (discovered?.builtin === true) {
      return err(
        'builtin-collision',
        `"${manifest.id}" is a built-in plugin of this Drey and cannot be replaced.`,
      );
    }

    return this.extract(manifest, entries);
  }

  /** Moves validated entries into the user root, with what an earlier version saved there. */
  private async extract(
    manifest: PluginManifest,
    entries: readonly ArchiveEntry[],
  ): Promise<PluginInstallResult> {
    const { userRoot, log } = this.deps;
    const target = path.join(userRoot, manifest.id);
    const staging = stagingFolder(userRoot, manifest.id);

    try {
      await settleExchange(userRoot, manifest.id, log);
      await fs.promises.rm(staging, { recursive: true, force: true });
      await fs.promises.mkdir(staging, { recursive: true });
      let total = 0;
      for (const entry of entries) {
        total += entry.data.length;
        if (total > MAX_UNCOMPRESSED_BYTES) {
          return err('too-large', 'The package expands beyond 1 GB.');
        }
        const file = path.join(staging, ...entry.name.split('/'));
        await fs.promises.mkdir(path.dirname(file), { recursive: true });
        // Linux and macOS start only a file with the execute bit; Windows takes the mode and ignores it.
        await fs.promises.writeFile(file, entry.data, { mode: entry.executable ? 0o755 : 0o644 });
      }
      const refusal = await this.deps.pluginHost.textRefusal(staging, manifest);
      if (refusal !== null) {
        return err('invalid-manifest', refusal);
      }
      const upgraded = isPackage(target);
      const files = entries.map((entry) => entry.name);
      if (fs.existsSync(target)) {
        await carryOver(target, staging, files);
      }
      await writeFileList(staging, files);
      await exchange(userRoot, manifest.id, (previous) => carryOver(previous, staging, files), log);
      log(`plugin package "${manifest.id}" v${manifest.version} installed to ${target}`);
      return {
        status: 'installed',
        pluginId: manifest.id,
        pluginName: manifest.name,
        upgraded,
      };
    } catch (error) {
      log(`plugin package "${manifest.id}" was not installed: ${asString(error)}`, 'warn');
      return err('io', inUse(manifest.name, error) ?? `Installing "${manifest.name}" failed: ${asString(error)}`);
    } finally {
      await fs.promises.rm(staging, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  /**
   * Removes a user-installed plugin (recycle bin first), whole or not at all:
   * its folder is renamed out of the way before anything is deleted. Refuses built-in
   * ids, also while a development folder stands in for one: their
   * `config.json` lives in the same tree and their code is not here to
   * remove. A folder that holds only settings is no installed plugin.
   */
  async uninstall(pluginId: string): Promise<PluginUninstallResult> {
    const discovered = this.deps.pluginHost.pluginById(pluginId);
    if (discovered?.builtin === true) {
      return {
        status: 'error',
        reason: 'builtin',
        message: `"${pluginId}" is built into Drey and cannot be removed.`,
      };
    }
    const { userRoot, log } = this.deps;
    const target = path.join(userRoot, pluginId);
    try {
      await settleExchange(userRoot, pluginId, log);
      if (!isPackage(target)) {
        return {
          status: 'error',
          reason: 'not-found',
          message: `No installed plugin "${pluginId}" was found.`,
        };
      }
      await clearLeftovers(userRoot, pluginId);
      const removed = await takeOut(userRoot, pluginId);
      await shell
        .trashItem(removed)
        .catch(() => fs.promises.rm(removed, { recursive: true, force: true }))
        .catch((error: unknown) => log(`plugin "${pluginId}": ${removed} could not be deleted: ${asString(error)}`, 'warn'));
    } catch (error) {
      return {
        status: 'error',
        reason: 'io',
        message: inUse(pluginId, error) ?? `Removing "${pluginId}" failed: ${asString(error)}`,
      };
    }
    log(`plugin "${pluginId}" removed from ${target}`);
    return { status: 'removed', pluginId };
  }
}

function err(
  reason: Extract<PluginInstallResult, { status: 'error' }>['reason'],
  message: string,
): PluginInstallResult {
  return { status: 'error', reason, message };
}

/** The sentence for a folder that cannot be renamed or a file that cannot be read because a program holds it, or null for another error. */
function inUse(name: string, error: unknown): string | null {
  const code = (error as NodeJS.ErrnoException | null)?.code ?? '';
  return ['EPERM', 'EBUSY', 'EACCES'].includes(code) ? i18n.t('plugins.in_use', { name }) : null;
}

function asString(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
