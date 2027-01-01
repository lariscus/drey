import * as path from 'node:path';
import { createRequire } from 'node:module';
import { plainFilesBelow, type VersionFiles } from './runtime-version';

/** What a native package needs to run: its code, and its programs for this computer, built here or shipped. */
const needed = (file: string): boolean => {
  const name = file.split(path.sep).join('/');
  return name === 'package.json' || name.startsWith('lib/') || name.startsWith('build/Release/') || name.startsWith(`prebuilds/${process.platform}-${process.arch}/`);
};

/**
 * The files of a package as code in `from` finds it, by their place in a copy. Electron-builder keeps such a package
 * beside the archive (`asarUnpack`): a program and a native module are real files.
 */
export async function nativeFiles(name: string, from: string): Promise<VersionFiles> {
  const folder = path.dirname(createRequire(path.join(from, 'from-here.js')).resolve(`${name}/package.json`)).replace(/([\\/])app\.asar([\\/])/, '$1app.asar.unpacked$2');
  const files = (await plainFilesBelow(folder)).filter((file) => needed(file) && !file.endsWith('.pdb') && !file.endsWith('.map'));
  return new Map(files.map((file) => [path.join('node_modules', name, file), path.join(folder, file)]));
}
