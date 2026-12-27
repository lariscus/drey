/** The Node a plugin is built with: the one release Drey fetches, and where it lies on this computer. */
import path from 'node:path';
import type { ListedFile } from '../../shared/node/file-loader';

/** The oldest Node the dev kit works with. */
export const NODE_MAJOR = 24;

export interface NodeRelease extends ListedFile {
  /** The folder its archive holds everything in. */
  readonly folder: string;
}

export const NODE_HOSTS: readonly string[] = ['nodejs.org'];

const release = (file: string, bytes: number, sha256: string): NodeRelease => ({
  url: `https://nodejs.org/dist/v24.20.0/${file}`,
  bytes,
  sha256,
  folder: file.replace(/\.(?:zip|tar\.gz)$/, ''),
});

/** By platform and processor, with the checksums of `SHASUMS256.txt` of that release. */
export const NODE_RELEASES: Readonly<Record<string, NodeRelease>> = {
  'win32-x64': release('node-v24.20.0-win-x64.zip', 37_539_751, '6cac9ffbca8f6a47091e4b5c772e0606049c3871cb67d900c0cedde630e545ba'),
  'linux-x64': release('node-v24.20.0-linux-x64.tar.gz', 58_006_679, '855d581f8a4eb1a8117e3426de25fe02770592febcfb31369aee1ffbfee9e8ec'),
};

/** A Node and the npm that came with it. */
export interface NodeProgram {
  readonly program: string;
  /** npm as a script for `program`: its commands beside Node are shell scripts, which Windows starts only through `cmd`. */
  readonly npm: string;
  /** What has to be on PATH for `node` and `npm`. */
  readonly folder: string;
}

/** The parts of a Node whose program is `file`. */
export function nodeAt(file: string, windows = process.platform === 'win32'): NodeProgram {
  const folder = path.dirname(file);
  return { program: file, folder, npm: path.join(folder, ...(windows ? [] : ['..', 'lib']), 'node_modules', 'npm', 'bin', 'npm-cli.js') };
}

/** Where Drey puts the release: `<tools>/<release>/`. */
export const ownNode = (tools: string, { folder }: NodeRelease, windows = process.platform === 'win32'): NodeProgram =>
  nodeAt(windows ? path.join(tools, folder, 'node.exe') : path.join(tools, folder, 'bin', 'node'), windows);
