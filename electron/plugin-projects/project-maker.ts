import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, rmdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { renameWithRetry, isEntryInUseError } from '../../shared/node/held-files';
import type { WorkspaceGit } from '../workspace';
import { ELECTRON_BYTES, hasElectron, isPackageLine, packageCount, PACKAGE_BYTES, watchLargest, type FetchedNote } from './downloads';
import type { KitArchive } from './kit-archive';
import type { NodeStore } from './node-store';
import type { NodeProgram } from './plugin-tools';
import { runProgram } from './run-program';

/** The file in `.drey/` of a new plugin's workspace that says what its project is. */
export const PROJECT_FILE = 'plugin-project.json';

export interface PluginProject {
  readonly id: string;
  readonly name: string;
  /** The project's folder, seen from the workspace folder. */
  readonly folder: string;
  /** Commands for a shell in that folder. */
  readonly check: string;
  readonly launch: string;
  readonly package: string;
  /** What Git ignores and a second working copy needs from the first. */
  readonly linkedFolders: readonly string[];
  /** The folder that has to be on PATH for these commands, when the computer has no Node of its own. */
  readonly node?: string;
}

export interface MakerDeps {
  readonly kit: KitArchive;
  readonly nodes: NodeStore;
  readonly fetched: FetchedNote;
  readonly git: Pick<WorkspaceGit, 'startRepository'>;
  /** The environment programs run with; asked for each project, as the network can change. */
  readonly env: () => Promise<NodeJS.ProcessEnv>;
  /** Called with the folder everything is made in, and with null once it is gone. */
  readonly working: (folder: string | null) => Promise<void>;
}

export interface WantedProject {
  readonly id: string;
  readonly name: string;
  /** The workspace folder: missing or empty. */
  readonly mainFolder: string;
}

type Tell = (loaded: number, total: number) => void;

/** Makes the project of a plugin: in a folder beside its place, which it moves to when everything is done. */
export class ProjectMaker {
  constructor(private readonly deps: MakerDeps) {}

  /** What has to be fetched first, in bytes. */
  async missing(): Promise<{ readonly node: number; readonly packages: number; readonly electron: number }> {
    const facts = await this.deps.kit.facts();
    const [node, packages, electron] = await Promise.all([this.deps.nodes.here(), this.deps.fetched.holds(facts.packages), hasElectron(facts.electron)]);
    return { node: node === null ? (this.deps.nodes.bytes ?? 0) : 0, packages: packages ? 0 : PACKAGE_BYTES, electron: electron ? 0 : ELECTRON_BYTES };
  }

  /** The workspace folder is there and whole when this resolves; else nothing of it is. */
  async make(wanted: WantedProject, tell: Tell, signal: AbortSignal): Promise<void> {
    const parent = path.dirname(wanted.mainFolder);
    const made = await mkdir(parent, { recursive: true });
    const work = await mkdtemp(path.join(parent, '.new-plugin-'));
    try {
      await this.deps.working(work);
      await this.fill(work, wanted, tell, signal);
      signal.throwIfAborted();
      await rmdir(wanted.mainFolder).catch(() => undefined);
      await moved(path.join(work, 'workspace'), wanted.mainFolder);
    } finally {
      await dropFolder(work);
      await this.deps.working(null);
      if (made !== undefined) {
        await rmdir(parent).catch(() => undefined); // empty only when nothing came of it
      }
    }
  }

  private async fill(work: string, wanted: WantedProject, tell: Tell, signal: AbortSignal): Promise<void> {
    const { kit, nodes, fetched, git } = this.deps;
    const missing = await this.missing();
    const total = missing.node + missing.packages + missing.electron;
    let before = 0;
    const step = (size: number) => (share: number): void => tell(before + Math.round(Math.min(1, share) * size), total);
    tell(0, total);
    const node = (await nodes.here()) ?? (await nodes.fetch(signal, (bytes) => step(missing.node)(bytes / (missing.node || 1))));
    before += missing.node;
    const main = path.join(work, 'workspace');
    const project = path.join(main, wanted.id);
    const run = await this.runner(node, project, path.join(work, 'temp'), signal);
    await mkdir(project, { recursive: true });
    await kit.withCommand((command) => run([command, kit.file, '--new', project, '--id', wanted.id, '--name', wanted.name]));
    await this.packages(project, run, node, step(missing.packages));
    before += missing.packages;
    await run(['tools/use-drey.mjs', kit.file, '--take']);
    await this.electron(project, path.join(work, 'temp'), run, step(missing.electron));
    tell(total, total);
    signal.throwIfAborted();
    const committed = await git.startRepository(project);
    if (!committed.ok) {
      throw new Error(committed.detail);
    }
    await writeAbout(main, wanted, nodes.fetched()?.folder === node.folder ? node : null);
    await fetched.add((await kit.facts()).packages);
  }

  private async runner(node: NodeProgram, cwd: string, temp: string, signal: AbortSignal): Promise<Run> {
    await mkdir(temp, { recursive: true });
    const env = withPath(withoutAllowScripts(await this.deps.env()), node.folder);
    return (args, onLine) => runProgram(node.program, args, { cwd, env: { ...env, TEMP: temp, TMP: temp, TMPDIR: temp }, signal, ...(onLine === undefined ? {} : { onLine }) });
  }

  private async packages(project: string, run: Run, { npm }: NodeProgram, share: (part: number) => void): Promise<void> {
    const count = packageCount(await readFile(path.join(project, 'package-lock.json'), 'utf8'));
    let here = 0;
    await run([npm, 'ci', '--no-audit', '--no-fund', '--no-update-notifier', '--loglevel', 'http'], (line) => {
      if (isPackageLine(line)) {
        here += 1;
        share(here / count);
      }
    });
  }

  /** npm brings the package; the program itself comes with its installer, which the first start would run. */
  private async electron(project: string, temp: string, run: Run, share: (part: number) => void): Promise<void> {
    const installer = path.join(project, 'node_modules', 'electron', 'install.js');
    if (!existsSync(installer)) {
      return;
    }
    const end = watchLargest(temp, (bytes) => share(bytes / ELECTRON_BYTES));
    try {
      await run([installer]);
    } finally {
      end();
    }
  }
}

type Run = (args: readonly string[], onLine?: (line: string) => void) => Promise<void>;

/** A Drey that npm started has this setting of the user's from it, and npm refuses it from there for the packages of a project. */
const withoutAllowScripts = (env: NodeJS.ProcessEnv): NodeJS.ProcessEnv => Object.fromEntries(Object.entries(env).filter(([name]) => name.toLowerCase() !== 'npm_config_allow_scripts'));

/** `folder` in front of PATH, whatever its spelling: the commands of npm start `node` by its name. */
function withPath(env: NodeJS.ProcessEnv, folder: string): NodeJS.ProcessEnv {
  const name = Object.keys(env).find((key) => key.toUpperCase() === 'PATH') ?? 'PATH';
  return { ...env, [name]: `${folder}${path.delimiter}${env[name] ?? ''}` };
}

async function writeAbout(main: string, { id, name }: WantedProject, own: NodeProgram | null): Promise<void> {
  const about: PluginProject = {
    id,
    name,
    folder: id,
    check: 'npm run check',
    launch: 'npm run try',
    package: 'npm run package',
    linkedFolders: ['node_modules', '.drey-kit', '.drey-docs'],
    ...(own === null ? {} : { node: own.folder }),
  };
  await mkdir(path.join(main, '.drey'), { recursive: true });
  await writeFile(path.join(main, '.drey', PROJECT_FILE), `${JSON.stringify(about, null, 2)}\n`);
}

/** Links in it, such as the one to the kit, go without what they lead to. */
export const dropFolder = (folder: string): Promise<void> => rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });

const PAUSE_MS = 500;
const TRIES = 20;

/** A virus scanner still reads the thousands of new files: a folder of them cannot be renamed until it is through. */
async function moved(from: string, to: string): Promise<void> {
  for (let tried = 1; ; tried++) {
    try {
      return await renameWithRetry(from, to);
    } catch (error) {
      if (tried === TRIES || !isEntryInUseError(error)) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
    }
  }
}
