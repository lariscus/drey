/**
 * Local plugin installation from a .zip package: the Settings →
 * All plugins "From file…" flow and the matching Remove for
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
import type { PluginInstallResult, PluginUninstallResult } from '../../shared/ipc-api';
import { MAX_ARCHIVE_BYTES } from './plugin-archive';
import { carryOver, writeFileList } from './plugin-data';
import type { PackageProblem } from './package-check';
import { readPackage, unpackInto, type ReadPackage } from './plugin-package';
import { clearLeftovers, exchange, isPackage, settleExchange, stagingFolder, takeOut } from './plugin-exchange';
import { hostVersions } from './plugin-requirements';

export interface PluginInstallerDeps {
  /** `<userData>/plugins` — the user-installed discovery root (ADR-0044). */
  readonly userRoot: string;
  readonly pluginHost: PluginHost;
  /** The version of this Drey, for `requires.drey`. */
  readonly dreyVersion: string;
  readonly log: (message: string, level?: 'info' | 'warn' | 'error') => void;
}

export class PluginInstaller {
  /** The plugins that changed since Drey started: the change applies at the next start. */
  private readonly changed = new Set<string>();
  /** What the user picked last, until it is installed. */
  private picked: string | null = null;
  private last: Promise<unknown> = Promise.resolve();

  constructor(private readonly deps: PluginInstallerDeps) {}

  /** Whether a change waits for a restart: of one plugin, or of any. */
  isWaiting(id?: string): boolean {
    return id === undefined ? this.changed.size > 0 : this.changed.has(id);
  }

  /** Native .zip pick; null when the user cancelled. */
  async pickArchive(): Promise<string | null> {
    const result = await dialog.showOpenDialog({
      title: 'Choose a plugin package (.zip)',
      properties: ['openFile'],
      filters: [{ name: 'Drey plugin package', extensions: ['zip'] }],
    });
    refocusRenderer();
    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }
    return (this.picked = result.filePaths[0]!);
  }

  /** For the window, where any plugin can call: only the package the user picked, and once for each pick. */
  installPicked(zipPath: string): Promise<PluginInstallResult> {
    if (zipPath !== this.picked) {
      return Promise.reject(new Error('The user did not pick this package.'));
    }
    this.picked = null;
    return this.install(zipPath);
  }

  /**
   * Validates + installs a package. Never throws — every failure is a typed
   * `{ status: 'error' }` the Settings UI can show as-is.
   */
  async install(zipPath: string): Promise<PluginInstallResult> {
    const read = await this.read(zipPath);
    return 'problem' in read ? { status: 'error', ...read.problem } : this.put(read);
  }

  /** What the package at `zipPath` holds, or why Drey does not take it. Nothing is written. */
  async read(zipPath: string): Promise<ReadPackage | { readonly problem: PackageProblem }> {
    const err = (reason: PackageProblem['reason'], message: string): { readonly problem: PackageProblem } => ({ problem: { reason, message } });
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

    return this.judge(archive, path.basename(zipPath));
  }

  /** The same for a package that is in memory; `name` is what a message calls it. */
  judge(archive: Buffer, name: string): ReadPackage | { readonly problem: PackageProblem } {
    return readPackage(archive, name, {
      versions: hostVersions(this.deps.dreyVersion),
      isBuiltin: (id) => this.deps.pluginHost.pluginById(id)?.builtin === true,
    });
  }

  /** Moves validated entries into the user root, with what an earlier version saved there. */
  put(read: ReadPackage): Promise<PluginInstallResult> {
    return this.inTurn(() => this.exchanged(read));
  }

  private async exchanged({ manifest, entries }: ReadPackage): Promise<PluginInstallResult> {
    const { userRoot, log } = this.deps;
    const target = path.join(userRoot, manifest.id);
    const staging = stagingFolder(userRoot, manifest.id);

    try {
      await settleExchange(userRoot, manifest.id, log);
      await fs.promises.rm(staging, { recursive: true, force: true });
      if (!(await unpackInto(staging, entries))) {
        return err('too-large', 'The package expands beyond 1 GB.');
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
      this.changed.add(manifest.id);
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
  uninstall(pluginId: string): Promise<PluginUninstallResult> {
    return this.inTurn(() => this.removed(pluginId));
  }

  private async removed(pluginId: string): Promise<PluginUninstallResult> {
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
    this.changed.add(pluginId);
    log(`plugin "${pluginId}" removed from ${target}`);
    return { status: 'removed', pluginId };
  }

  /** One change of the plugins' folder at a time: two of one plugin would share the folder they unpack in. */
  private inTurn<T>(change: () => Promise<T>): Promise<T> {
    const next = this.last.then(change);
    this.last = next.catch(() => undefined);
    return next;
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
