/** *New plugin…*: what a name would become, and the making of its project and workspace (ADR-0197). */
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { NewPluginLook, NewPluginProgress, NewPluginResult } from '../../shared/ipc/plugin-projects';
import { i18n } from '../../shared/i18n';
import { LoadError } from '../../shared/node/file-loader';
import { workspaceFolderName } from '../../shared/workspace-location';
import type { WorkspaceManager } from '../workspace';
import { dropFolder, dropLeft, isRunning, isTaken, WORK_PREFIX } from './folders';
import { pluginIdOf } from './plugin-id';
import { ProjectMaker, type MakerDeps } from './project-maker';
import { ProgramFailed } from './run-program';

export interface PluginProjectsDeps extends Omit<MakerDeps, 'working'> {
  /** Drey's folder for what it fetched for building plugins. */
  readonly tools: string;
  readonly workspaces: Pick<WorkspaceManager, 'state' | 'create' | 'forget'>;
  /** The name of the plugin that has this id already, null when it is free. */
  readonly pluginNamed: (id: string) => Promise<string | null>;
  readonly hasGit: () => Promise<boolean>;
  /** Makes a Node that Drey fetched known to the terminals in Drey. */
  readonly offerNode: (folder: string) => void;
  readonly packaged: boolean;
}

/** npm's codes for a registry it cannot reach. */
const NO_NETWORK = /\b(?:ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENETUNREACH|ERR_SOCKET_TIMEOUT)\b/;
/** The folder a Drey that was ended works in, for the next one to clear. */
const WORK_NOTE = 'working.json';

export class PluginProjects {
  private readonly maker: ProjectMaker;
  private running: { readonly stop: AbortController; readonly done: Promise<NewPluginResult> } | null = null;

  constructor(private readonly deps: PluginProjectsDeps) {
    this.maker = new ProjectMaker({ ...deps, working: (folder) => this.note(folder) });
  }

  async look(nameIn: string, parent: string | null): Promise<NewPluginLook> {
    const name = nameIn.trim();
    const folder = this.folderFor(name, parent);
    const problem = (await this.unable()) ?? (name === '' ? null : await this.taken(name, folder));
    const missing = problem === null ? await this.maker.missing() : { node: 0, packages: 0, electron: 0 };
    return { folder, problem, download: missing.node + missing.packages + missing.electron };
  }

  get isMaking(): boolean {
    return this.running !== null;
  }

  /** One at a time: a second call answers with the end of the first. `purpose` becomes the About of the workspace. */
  create(name: string, parent: string | null, tell: (progress: NewPluginProgress) => void, purpose = ''): Promise<NewPluginResult> {
    if (this.running === null) {
      const stop = new AbortController();
      const done = this.make({ name: name.trim(), parent, purpose }, tell, stop.signal).finally(() => (this.running = null));
      this.running = { stop, done };
    }
    return this.running.done;
  }

  /** Resolves when nothing of it runs any more and nothing of it is left. */
  async stop(): Promise<void> {
    this.running?.stop.abort();
    await this.running?.done;
  }

  /** For the end of Drey: `stop`, but no longer than this. What is left then, the next start clears. */
  async close(atMost: number): Promise<void> {
    let timer: NodeJS.Timeout | undefined;
    await Promise.race([this.stop(), new Promise((resolve) => (timer = setTimeout(resolve, atMost)))]);
    clearTimeout(timer);
  }

  /** Clears what a Drey left that was ended while it made a project or fetched a Node. */
  async sweep(): Promise<void> {
    await this.deps.nodes.sweep();
    const note = path.join(this.deps.tools, WORK_NOTE);
    const left = await readFile(note, 'utf8').then((text) => JSON.parse(text) as { readonly folder?: string; readonly pid: number }).catch(() => null);
    if (left !== null && this.running === null && !isRunning(left.pid)) {
      await dropLeft(left.folder ?? '', WORK_PREFIX);
      await rm(note, { force: true });
    }
  }

  private async make({ name, parent, purpose }: { readonly name: string; readonly parent: string | null; readonly purpose: string }, tell: (progress: NewPluginProgress) => void, signal: AbortSignal): Promise<NewPluginResult> {
    try {
      const { folder, problem } = await this.look(name, parent);
      if (problem !== null || name === '') {
        return { status: 'failed', message: problem ?? i18n.t('new_plugin.no_name') };
      }
      await this.maker.make({ id: pluginIdOf(name), name, mainFolder: folder }, (loaded, total) => tell({ loaded, total }), signal);
      const result = await this.opened({ name, folder, purpose }, signal);
      const own = this.deps.nodes.fetched();
      if (own !== null) {
        this.deps.offerNode(own.folder);
      }
      return result;
    } catch (error) {
      if (signal.aborted) {
        return { status: 'stopped' };
      }
      this.deps.log(`new plugin "${name}": ${error instanceof ProgramFailed ? error.lines.join('\n') : String(error)}`, 'warn');
      return { status: 'failed', message: messageOf(error) };
    }
  }

  /** The workspace of the project that is in its place. When there is none in the end, the project goes too. */
  private async opened({ name, folder, purpose }: { readonly name: string; readonly folder: string; readonly purpose: string }, signal: AbortSignal): Promise<NewPluginResult> {
    const { workspaces } = this.deps;
    try {
      signal.throwIfAborted();
      const made = await workspaces.create({ name, mainFolder: folder, existingFolder: true, ...(purpose === '' ? {} : { purpose }), folders: [path.join(folder, pluginIdOf(name))], readOnlyFolders: [] }, { byNewPlugin: true });
      if (!made.ok) {
        throw new Error(made.error);
      }
      if (signal.aborted) {
        workspaces.forget(made.id);
        signal.throwIfAborted();
      }
      return { status: 'made', workspaceId: made.id };
    } catch (error) {
      await dropFolder(folder);
      throw error;
    }
  }

  private folderFor(name: string, parent: string | null): string {
    return path.join(parent ?? this.deps.workspaces.state().newWorkspacesIn, name === '' ? '' : workspaceFolderName(name));
  }

  /** What this computer or this Drey lacks. */
  private async unable(): Promise<string | null> {
    const { kit, nodes, packaged, hasGit } = this.deps;
    if (!kit.exists) {
      return packaged ? i18n.t('new_plugin.no_kit') : i18n.t('new_plugin.no_kit_built', { file: kit.file });
    }
    if (!(await hasGit())) {
      return i18n.t('new_plugin.no_git');
    }
    return nodes.bytes === null && (await nodes.here()) === null ? i18n.t('new_plugin.no_node') : null;
  }

  private async taken(name: string, folder: string): Promise<string | null> {
    const same = this.deps.workspaces.state().workspaces.find((one) => one.name.toLowerCase() === name.toLowerCase());
    if (same !== undefined) {
      return i18n.t('new_plugin.taken_workspace', { name: same.name });
    }
    const plugin = await this.deps.pluginNamed(pluginIdOf(name));
    if (plugin !== null) {
      return i18n.t('new_plugin.taken_plugin', { name: plugin });
    }
    return isTaken(folder) ? i18n.t('new_plugin.taken_folder') : null;
  }

  private async note(folder: string | null): Promise<void> {
    const file = path.join(this.deps.tools, WORK_NOTE);
    if (folder === null) {
      await rm(file, { force: true });
      return;
    }
    await mkdir(this.deps.tools, { recursive: true });
    await writeFile(file, JSON.stringify({ folder, pid: process.pid }));
  }
}

/** One sentence for the dialog. */
function messageOf(error: unknown): string {
  if (error instanceof LoadError) {
    return i18n.t(error.kind === 'wrong' ? 'new_plugin.wrong_file' : 'new_plugin.offline', { host: new URL(error.file.url).hostname });
  }
  if ((error as NodeJS.ErrnoException).code === 'ENOSPC') {
    return i18n.t('new_plugin.no_space');
  }
  if (!(error instanceof ProgramFailed)) {
    return error instanceof Error ? error.message : String(error);
  }
  if (error.lines.some((line) => /\bENOSPC\b/.test(line))) {
    return i18n.t('new_plugin.no_space');
  }
  if (error.lines.some((line) => NO_NETWORK.test(line))) {
    return i18n.t('new_plugin.no_network');
  }
  const said = error.lines.filter((line) => /^npm error (?!code |A complete log)/.test(line)).map((line) => line.slice('npm error '.length));
  return said[0] ?? error.message;
}
