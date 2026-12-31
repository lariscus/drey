/**
 * Where the plugin stands: the active vault (the workspace's
 * main folder), its project file `.drey/blender.md`, the plugin's settings,
 * and the connector they select. Host and port come from the project file
 * when it names them, else from Settings (several Blenders, one per
 * project). Paths are always resolved inside the vault.
 */
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { MainPluginContext } from '../../../shared/plugin-api';
import { DEFAULT_PROJECT, PROJECT_FILE_PATH, parseProjectFile, type ProjectFile } from '../shared/project-file';
import { DEFAULT_BRIDGE_SETTINGS, normalizeBridgeSettings, type BridgeSettings } from '../shared/settings';
import { McpForBlenderConnector, type BlenderConnector } from './connector';

export interface VaultFile {
  readonly vaultId: string;
  /** Vault-relative, `/`-separated. */
  readonly path: string;
  readonly absolute: string;
}

/** The core read point's verdict on one file (`ctx.vault.judgeRead`). */
export interface ReadVerdict {
  /** The refusal as a sentence for the model; null when the file may be read. */
  readonly closed: string | null;
  /** It lies in a *Private* folder: reading it binds the conversation. */
  readonly private: boolean;
  /** The folder with text from others it lies in, as the owner reads its name (ADR-0152). */
  readonly foreign?: string;
}

/** The same on the scene open in Blender. `files`: what its file is in the folders Drey knows; one place, or more where they lie in each other. */
export interface SceneVerdict {
  readonly closed: boolean;
  readonly private: boolean;
  readonly files: readonly Pick<VaultFile, 'vaultId' | 'path'>[];
}

/** The project as one turn's connection may read it: the defaults when the file is closed to it. */
export interface TurnProject {
  readonly project: ProjectFile;
  readonly closed: boolean;
  readonly private: boolean;
  /** The folder with text from others its file lies in. */
  readonly foreign?: string;
}

const NOT_JUDGED: ReadVerdict = { closed: 'Error: the app could not check this file against the access lists, so it is not read.', private: false };

export class ProjectContext {
  private connector: BlenderConnector | null = null;
  private settingsCache: BridgeSettings = DEFAULT_BRIDGE_SETTINGS;
  private projectCache: { vaultId: string | null; project: ProjectFile; present: boolean } = { vaultId: null, project: DEFAULT_PROJECT, present: false };

  constructor(private readonly ctx: MainPluginContext) {}

  /** Re-reads Settings and the project file; called before every panel refresh and every turn. */
  async refresh(): Promise<void> {
    const keys = Object.keys(DEFAULT_BRIDGE_SETTINGS) as (keyof BridgeSettings)[];
    const raw: Partial<Record<keyof BridgeSettings, unknown>> = {};
    for (const key of keys) {
      raw[key] = await this.ctx.config.get<unknown>(key).catch(() => undefined);
    }
    this.settingsCache = normalizeBridgeSettings(raw);
    const vaultId = await this.activeVaultId();
    const project = await this.readProject(vaultId);
    this.projectCache = { vaultId, project: project ?? DEFAULT_PROJECT, present: project !== null };
  }

  get settings(): BridgeSettings {
    return this.settingsCache;
  }

  /** As the owner's own panels use it, and for where to connect. A turn takes {@link projectFor}. */
  get project(): ProjectFile {
    return this.projectCache.project;
  }

  get vaultId(): string | null {
    return this.projectCache.vaultId;
  }

  /** The connector for the current host and port; a new one when they changed. */
  connectorNow(): BlenderConnector {
    const host = this.project.host ?? this.settings.host;
    const port = this.project.port ?? this.settings.port;
    if (this.connector === null || this.connector.address !== `${host}:${port}`) {
      this.connector = new McpForBlenderConnector(host, port, (message) => this.ctx.log(message, 'warn'));
    }
    return this.connector;
  }

  /** A vault path of the active vault as an absolute path; null when it leaves the vault. */
  resolve(vaultPath: string, vaultId: string | null = this.vaultId): VaultFile | null {
    if (vaultId === null) {
      return null;
    }
    const clean = vaultPath.replace(/\\/g, '/').replace(/^\/+/, '');
    const absolute = this.ctx.vault.resolveAssetPath(clean, { vaultId });
    return absolute === null ? null : { vaultId, path: clean, absolute };
  }

  /** The read point's verdict on a file for a connection that may (`mayReadPrivate`) or may not read *Private*; a failure is a refusal. */
  async judge({ vaultId, path: file }: Pick<VaultFile, 'vaultId' | 'path'>, mayReadPrivate: boolean): Promise<ReadVerdict> {
    const { vault } = this.ctx;
    const verdict = await vault.judgeRead(file, { vaultId, mayReadPrivate }).catch(() => NOT_JUDGED);
    if (verdict.closed !== null) {
      return verdict;
    }
    // It rejects for a file with a second name on disk (a hard link), which may lie in a closed folder.
    return vault.landingOf(file, { vaultId }).then(
      () => verdict,
      () => ({ closed: `Error: ${file} has more than one name on disk (a hard link), so its other names cannot be checked against the access lists. It is not read.`, private: false }),
    );
  }

  /**
   * The verdict on the scene open in Blender, by where its file lies: what a model hears and sees of the scene is that
   * file's. One that lies in no folder of Drey's, or was never saved, is open.
   */
  async judgeScene(blend: string, mayReadPrivate: boolean): Promise<SceneVerdict> {
    const vaults = blend === '' ? [] : await this.ctx.vault.listAllVaults().catch(() => null);
    if (vaults === null) {
      return { closed: true, private: false, files: [] };
    }
    const files = vaults.flatMap(({ id, path: root }) => {
      const at = path.relative(root, blend);
      return at === '' || at.startsWith('..') || path.isAbsolute(at) ? [] : [{ vaultId: id, path: at.split(path.sep).join('/') }];
    });
    const verdicts = await Promise.all(files.map((file) => this.judge(file, mayReadPrivate)));
    return { closed: verdicts.some(({ closed }) => closed !== null), private: verdicts.some((verdict) => verdict.private), files };
  }

  /** The project file for a turn on such a connection. */
  async projectFor(mayReadPrivate: boolean): Promise<TurnProject> {
    const { vaultId, project, present } = this.projectCache;
    if (vaultId === null || !present) {
      return { project: DEFAULT_PROJECT, closed: false, private: false };
    }
    const verdict = await this.judge({ vaultId, path: PROJECT_FILE_PATH }, mayReadPrivate);
    return verdict.closed === null ? { project, closed: false, private: verdict.private, ...(verdict.foreign === undefined ? {} : { foreign: verdict.foreign }) } : { project: DEFAULT_PROJECT, closed: true, private: false };
  }

  readText(file: VaultFile): Promise<string> {
    return this.ctx.vault.read(file.path, { vaultId: file.vaultId });
  }

  /** Where the next proof render goes: the project's `proof.out`, a timestamped PNG. */
  proofTarget(prefix: string, project: ProjectFile): VaultFile | null {
    const now = new Date();
    const p = (n: number): string => String(n).padStart(2, '0');
    const stamp = `${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}`;
    const dir = project.proof.out.replace(/\\/g, '/').replace(/\/+$/, '');
    // Two renders of one second, such as variants to choose from: the second does not take the place of the first.
    for (let at = 1; ; at += 1) {
      const file = this.resolve(`${dir === '' ? '' : `${dir}/`}${prefix}-${stamp}${at === 1 ? '' : `-${at}`}.png`);
      if (file === null || !existsSync(file.absolute)) {
        return file;
      }
    }
  }

  /** The Blender program: the project's, else Settings', else the newest under Program Files. */
  blenderProgram(): string | null {
    return this.project.blender ?? (this.settings.blender !== '' ? this.settings.blender : null);
  }

  private async activeVaultId(): Promise<string | null> {
    const vaults = await this.ctx.vault.listVaults().catch(() => []);
    return vaults.find((v) => v.active)?.id ?? vaults[0]?.id ?? null;
  }

  private async readProject(vaultId: string | null): Promise<ProjectFile | null> {
    const file = vaultId === null ? null : this.ctx.vault.resolveAssetPath(PROJECT_FILE_PATH, { vaultId });
    if (file === null) {
      return null;
    }
    try {
      return parseProjectFile(await readFile(path.normalize(file), 'utf8'));
    } catch {
      return null;
    }
  }
}
