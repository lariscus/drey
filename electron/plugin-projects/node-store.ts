import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import type { FileLoader } from '../../shared/node/file-loader';
import { findOnPath, userEnvironment } from '../../shared/node/program-search';
import { NODE_MAJOR, nodeAt, ownNode, type NodeProgram, type NodeRelease } from './plugin-tools';
import { runProgram, TAR } from './run-program';

const run = promisify(execFile);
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
    const unpacked = await mkdtemp(path.join(this.tools, 'node-'));
    try {
      await runProgram(TAR, ['-xf', `${archive}.part`, '-C', unpacked], { cwd: this.tools, env: userEnvironment(), signal });
      const folder = path.join(this.tools, release.folder);
      await rm(folder, { recursive: true, force: true });
      await rename(path.join(unpacked, release.folder), folder);
    } finally {
      await rm(unpacked, { recursive: true, force: true });
    }
    await rm(`${archive}.part`, { force: true });
    return ownNode(this.tools, release);
  }
}
