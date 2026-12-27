import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import type { FileLoader } from '../../shared/node/file-loader';
import { findOnPath, userEnvironment } from '../../shared/node/program-search';
import { readZipEntries } from '../../shared/node/zip-entries';
import { dropFolder, dropLeft, isRunning } from './folders';
import { NODE_MAJOR, nodeAt, ownNode, type NodeProgram, type NodeRelease } from './plugin-tools';
import { runProgram } from './run-program';

const run = promisify(execFile);
/** A folder a release is unpacked in, `.unpack-<process>-<six signs>`: one that nobody works in any more can be told. */
const UNPACK = '.unpack-';
const ASK = 'console.log(JSON.stringify([process.versions.node, process.execPath]))';

/** The Node on PATH with its npm, null when there is none that will do. */
export async function nodeOnPath(env: NodeJS.ProcessEnv): Promise<NodeProgram | null> {
  const file = process.platform === 'win32' ? findOnPath('node', env) : 'node';
  if (file === null) {
    return null;
  }
  try {
    const [version, real] = JSON.parse((await run(file, ['-e', ASK], { env, windowsHide: true })).stdout) as [string, string];
    const found = nodeAt(real);
    return Number(version.split('.')[0]) >= NODE_MAJOR && existsSync(found.npm) ? found : null;
  } catch {
    return null; // no Node that starts
  }
}

/** The Node plugins are built with: the user's own when it is new enough, else a release Drey fetches once. */
export class NodeStore {
  constructor(
    private readonly tools: string,
    /** null: Drey knows no release for this platform. */
    private readonly release: NodeRelease | null,
    private readonly loader: Pick<FileLoader, 'load'>,
    private readonly onPath: () => Promise<NodeProgram | null> = () => nodeOnPath(userEnvironment()),
  ) {}

  /** The Node that is here; else null. */
  async here(): Promise<NodeProgram | null> {
    return (await this.onPath()) ?? this.fetched();
  }

  /** Drey's own, once it was fetched. */
  fetched(): NodeProgram | null {
    const own = this.release === null ? null : ownNode(this.tools, this.release);
    return own !== null && existsSync(own.npm) ? own : null;
  }

  /** What a fetch would take; null when there is nothing to fetch for this platform. */
  get bytes(): number | null {
    return this.release?.bytes ?? null;
  }

  /** Fetches the release, whose checksum the loader holds against the list, and unpacks it. */
  async fetch(signal: AbortSignal, onBytes: (bytes: number) => void): Promise<NodeProgram> {
    const release = this.release!;
    const archive = path.join(this.tools, path.basename(release.url));
    await this.loader.load(release, `${archive}.part`, onBytes, signal);
    await mkdir(this.tools, { recursive: true });
    const unpacked = await mkdtemp(path.join(this.tools, `${UNPACK}${process.pid}-`));
    try {
      await unpack(`${archive}.part`, unpacked, signal);
      const folder = path.join(this.tools, release.folder);
      await rm(folder, { recursive: true, force: true });
      await rename(path.join(unpacked, release.folder), folder);
    } finally {
      await dropFolder(unpacked);
    }
    await rm(`${archive}.part`, { force: true });
    return ownNode(this.tools, release);
  }

  /** Deletes what a Drey left that was ended while it unpacked. */
  async sweep(): Promise<void> {
    for (const name of await readdir(this.tools).catch((): string[] => [])) {
      const [prefix, pid] = /^\.unpack-(\d+)-/.exec(name) ?? [];
      if (prefix !== undefined && !isRunning(Number(pid))) {
        await dropLeft(path.join(this.tools, name), prefix);
      }
    }
  }
}

/**
 * Unpacks a release. The zip for Windows here, as the `tar` of Windows cannot enter a folder whose name has signs outside
 * its code page; the archive for Linux, which has links in it, by the `tar` there, which knows no code page.
 */
async function unpack(archive: string, folder: string, signal: AbortSignal): Promise<void> {
  if (!archive.endsWith('.zip.part')) {
    return runProgram('tar', ['-xf', archive, '-C', folder], { cwd: folder, env: userEnvironment(), signal });
  }
  for (const { name, data } of readZipEntries(await readFile(archive))) {
    signal.throwIfAborted();
    const file = path.join(folder, name);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, data);
  }
}
