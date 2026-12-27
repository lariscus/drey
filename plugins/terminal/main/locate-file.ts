import { promises as fs } from 'node:fs';
import path from 'node:path';
import { externalDocumentExtension } from '../../../shared/external-document';
import type { LocatedFile, LocatePayload } from '../shared/protocol';

export interface LocateFs {
  realpath(p: string): Promise<string>;
  isFile(p: string): Promise<boolean>;
}

export const nodeLocateFs: LocateFs = {
  realpath: (p) => fs.realpath(p),
  isFile: async (p) => (await fs.stat(p)).isFile(),
};

export interface LocateRoot {
  readonly id: string;
  readonly path: string;
}

/**
 * The file a terminal's output names, when it stands in a folder of the open workspace, else null. The path is what a
 * program printed: nothing outside the folders is touched, not even to see whether it is there (a path to another
 * computer would send the Windows login to it), and a link that leads out of them is refused.
 */
export async function locateFile(
  { path: named, folder }: LocatePayload,
  roots: readonly LocateRoot[],
  fsApi: LocateFs = nodeLocateFs,
  platform: NodeJS.Platform = process.platform,
): Promise<LocatedFile | null> {
  const windows = platform === 'win32';
  const paths = windows ? path.win32 : path.posix;
  // `\\x` without a drive letter and `C:x` would be read against whatever drive or folder Drey happens to stand in.
  const complete = (p: string): boolean => (windows ? /^([a-z]:[\\/]|[\\/]{2})/i.test(p) : paths.isAbsolute(p));
  if (windows && !complete(named) && /^([a-z]:|[\\/])/i.test(named)) {
    return null;
  }
  if (!complete(named) && !complete(folder)) {
    return null;
  }
  const full = paths.resolve(folder, named);
  const inside = (root: string, file: string): boolean => {
    const relative = paths.relative(root, file);
    return relative !== '' && relative !== '..' && !relative.startsWith(`..${paths.sep}`) && !paths.isAbsolute(relative);
  };
  const real = await Promise.all(roots.map(async (root) => ({ ...root, real: await fsApi.realpath(root.path).catch(() => null) })));
  if (!real.some((root) => root.real !== null && (inside(root.path, full) || inside(root.real, full)))) {
    return null;
  }
  const file = await fsApi.realpath(full).catch(() => null);
  // What Drey would hand to another program through Windows is no link: a program's output never starts one.
  if (file === null || externalDocumentExtension(file) !== null || !(await fsApi.isFile(file).catch(() => false))) {
    return null;
  }
  // The innermost folder that holds it: a repository inside the main folder names the file itself.
  const home = real.filter((root) => root.real !== null && inside(root.real, file)).sort((a, b) => b.real!.length - a.real!.length)[0];
  return home === undefined ? null : { vaultId: home.id, path: paths.relative(home.real!, file).split(paths.sep).join('/') };
}
