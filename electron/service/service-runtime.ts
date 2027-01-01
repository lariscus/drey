import { execFile } from 'node:child_process';
import { promises as fsp } from 'node:fs';
import * as path from 'node:path';
import { promisify } from 'node:util';
import { isPluginSettings, requireClosure } from '../../packages/drey-service/src/build-stamp';
import type { LaunchTarget } from '../../packages/drey-service/src/launch';
import type { NamedPart } from '../../packages/drey-service/src/load-parts';
import { liesBelow, realPathOf } from '../../packages/drey-service/src/real-path';
import { ELECTRON_FOLDER, runtimeFoldersOf } from '../../packages/drey-service/src/runtime/runtime-folders';
import { nativeFiles } from './native-package';
import { contentHash, filesOf, plainFilesBelow, putVersion, type VersionFiles } from './runtime-version';
import { messageOf, type DreyServicePart, type Log } from './service-types';

/** Not `drey…`: without PowerShell the installer ends programs by Drey's name. */
const PROGRAM = 'drey-service.exe';
/** What Electron's program does not start without, even as plain Node. */
const BESIDE_PROGRAM = ['icudtl.dat', 'v8_context_snapshot.bin'];
const SIZES = 'copied.json';
/** The first start of a new program is looked through by a virus scanner. */
const TRIAL_MS = 60_000;

export interface ServiceRuntimeDeps {
  /** The service's home. */
  readonly home: string;
  /** Drey's own program, Electron's. */
  readonly program: string;
  readonly electronVersion: string;
  /** The service's one file in Drey's build (`scripts/bundle-service.mjs`). */
  readonly entry: string;
  /** Drey's app folder. */
  readonly drey: string;
  /** The folders a part's plugin may lie in. */
  readonly plugins: readonly string[];
  /** The folder of Drey's own plugins, in its build: `scripts/plugin-service.mjs` puts what such a part uses into one folder. */
  readonly ownPlugins: string;
  readonly log: Log;
  /** This part cannot be copied, and why. */
  readonly leftOut: (id: string, reason: string) => void;
}

/** Everything a service is started from, copied. */
export type RuntimeCopy = Required<Pick<LaunchTarget, 'execPath' | 'entry' | 'app' | 'drey' | 'parts'>>;

/**
 * The service's own folder (ADR-0164): what it runs from is copied into its home, so that no update of Drey, whose
 * installer ends and replaces everything in Drey's folder, touches it. Copied and not linked: a link is the same file,
 * and the running service would read what the installer writes.
 */
export class ServiceRuntime {
  constructor(private readonly deps: ServiceRuntimeDeps) {}

  /** The copies for a service with these parts. Rejects when something of it cannot be copied. */
  async prepare(parts: readonly DreyServicePart[]): Promise<RuntimeCopy> {
    const { home, drey, program } = this.deps;
    const { root } = runtimeFoldersOf(home);
    await fsp.mkdir(root, { recursive: true });
    if (realPathOf(root).toLowerCase() !== path.join(realPathOf(home), path.basename(root)).toLowerCase()) {
      throw new Error(`${root} leads to another place`);
    }
    const execPath = await this.electron();
    return { execPath, entry: await this.service(), app: program, drey, parts: await this.parts(parts) };
  }

  private async electron(): Promise<string> {
    const { home, program, electronVersion } = this.deps;
    const { root } = runtimeFoldersOf(home);
    const files = new Map([[PROGRAM, program], ...BESIDE_PROGRAM.map((name) => [name, path.join(path.dirname(program), name)] as const)]);
    const folder = await putVersion({
      root,
      // By Electron's version: the firewall of Windows knows a program by its path.
      folder: path.join(root, `${ELECTRON_FOLDER}${electronVersion}`),
      write: async (into) => {
        await copyAll([...files].map(([name, from]) => [from, path.join(into, name)]));
        const sizes = await Promise.all([...files].map(async ([name, from]) => [name, (await fsp.stat(from)).size] as const));
        await fsp.writeFile(path.join(into, SIZES), JSON.stringify(Object.fromEntries(sizes)));
      },
      whole: async (one) => {
        const sizes = JSON.parse(await fsp.readFile(path.join(one, SIZES), 'utf8')) as Readonly<Record<string, number>>;
        const same = await Promise.all([...files.keys()].map(async (name) => (await fsp.stat(path.join(one, name))).size === sizes[name]));
        return same.every(Boolean);
      },
    });
    const copy = path.join(folder, PROGRAM);
    // A rule of the computer may forbid programs in the user's folder: better known now than by a service that never comes.
    await promisify(execFile)(copy, ['-e', '0'], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, timeout: TRIAL_MS, windowsHide: true });
    return copy;
  }

  private async service(): Promise<string> {
    const { home, entry } = this.deps;
    const { root, service } = runtimeFoldersOf(home);
    const name = path.basename(entry);
    if ((await requireClosure(entry)).length !== 1) {
      throw new Error(`${entry} needs files beside it`);
    }
    return path.join(await this.copy(root, service, filesOf(path.dirname(entry), [name])), name);
  }

  private async parts(parts: readonly DreyServicePart[]): Promise<readonly NamedPart[]> {
    const { root, parts: into } = runtimeFoldersOf(this.deps.home);
    const own = realPathOf(this.deps.ownPlugins);
    const copies = await Promise.all(
      parts.flatMap(({ id, entry, stamped = [] }) => (entry === null ? [] : [{ id, entry, stamped }])).map(async ({ id, entry, stamped }) => {
        if (liesBelow(realPathOf(entry), own)) {
          return this.ownPart(id, entry);
        }
        const plugin = this.pluginOf(entry);
        const used = [...(await requireClosure(realPathOf(entry))), ...stamped.map(realPathOf)];
        const strange = used.find((file) => !liesBelow(file, plugin));
        if (strange !== undefined) {
          throw new Error(`the part "${id}" uses ${strange}, which is not in its plugin`);
        }
        const folder = await this.copy(root, path.join(into, id), filesOf(plugin, (await plainFilesBelow(plugin)).filter((file) => !isPluginSettings(file))));
        return [{ id, entry: path.join(folder, path.relative(plugin, realPathOf(entry))), from: entry }];
      }),
    );
    return copies.flat();
  }

  /**
   * A part of Drey's own: its folder and the native packages it names. Without a copy it stays out, and its plugin does
   * without the service: from Drey's folder it would hold the files an installer replaces, for the other parts too.
   */
  private async ownPart(id: string, entry: string): Promise<readonly NamedPart[]> {
    const { root, parts: into } = runtimeFoldersOf(this.deps.home);
    try {
      const from = path.dirname(realPathOf(entry));
      const names = JSON.parse(await fsp.readFile(path.join(from, 'native.json'), 'utf8')) as readonly string[];
      const native = await Promise.all(names.map((name) => nativeFiles(name, from)));
      const own = [...filesOf(from, await plainFilesBelow(from))].map(([name, file]) => [path.join('service', name), file] as const);
      const folder = await this.copy(root, path.join(into, id), new Map([...own, ...native.flatMap((files) => [...files])]));
      return [{ id, entry: path.join(folder, 'service', path.basename(entry)), from: entry }];
    } catch (error) {
      const reason = `the part "${id}" stays out of Drey Service, it could not be copied: ${messageOf(error)}`;
      this.deps.log(reason, 'warn');
      this.deps.leftOut(id, reason);
      return [];
    }
  }

  /** The folder of the plugin a file belongs to. */
  private pluginOf(entry: string): string {
    const file = realPathOf(entry);
    const folder = this.deps.plugins.map(realPathOf).find((one) => liesBelow(file, one));
    if (folder === undefined) {
      throw new Error(`${entry} does not lie in a plugin folder of Drey`);
    }
    return path.join(folder, path.relative(folder, file).split(path.sep)[0]!);
  }

  /** These files as a version below `into`, named by what is in them. */
  private async copy(root: string, into: string, files: VersionFiles): Promise<string> {
    const hash = await contentHash(files);
    return putVersion({
      root,
      folder: path.join(into, hash),
      write: async (folder) => {
        for (const below of new Set([...files.keys()].map((name) => path.dirname(name)))) {
          await fsp.mkdir(path.join(folder, below), { recursive: true });
        }
        await copyAll([...files].map(([name, from]) => [from, path.join(folder, name)]));
      },
      whole: async (folder) => (await contentHash(filesOf(folder, await plainFilesBelow(folder)))) === hash,
    });
  }
}

/** Ends when no copy runs any more, also after one failed: the unfinished folder is removed then. */
async function copyAll(files: readonly (readonly [from: string, to: string])[]): Promise<void> {
  const failed = (await Promise.allSettled(files.map(([from, to]) => fsp.copyFile(from, to)))).find((one) => one.status === 'rejected');
  if (failed !== undefined) {
    throw failed.reason;
  }
}
