import { promises as fs } from 'node:fs';
import path from 'node:path';

/** The file-system calls the check needs; the specs hand in fakes. */
export interface StartFolderFs {
  realpath(p: string): Promise<string>;
  isDirectory(p: string): Promise<boolean>;
}

export const nodeStartFolderFs: StartFolderFs = {
  realpath: (p) => fs.realpath(p),
  isDirectory: async (p) => (await fs.stat(p)).isDirectory(),
};

export class StartFolderError extends Error {
  /** `missing`: no such folder; `outside`: not an absolute path inside a vault or the home folder. */
  constructor(
    message: string,
    readonly kind: 'missing' | 'outside' = 'outside',
  ) {
    super(message);
    this.name = 'StartFolderError';
  }
}

/**
 * Checks the folder a terminal is to start in (ADR-0122): it
 * must be an absolute path to an existing directory that, after links and
 * junctions are resolved, lies inside one of `roots` — the open vaults and
 * the home folder. Returns the resolved folder; throws `StartFolderError`
 * otherwise. Windows compares case-insensitively.
 */
export async function resolveStartFolder(
  cwd: string,
  roots: readonly string[],
  fsApi: StartFolderFs = nodeStartFolderFs,
  platform: NodeJS.Platform = process.platform,
): Promise<string> {
  const pathApi = platform === 'win32' ? path.win32 : path.posix;
  if (!pathApi.isAbsolute(cwd)) {
    throw new StartFolderError('The start folder must be an absolute path');
  }
  let resolved: string;
  try {
    resolved = await fsApi.realpath(pathApi.normalize(cwd));
  } catch {
    throw new StartFolderError('The start folder does not exist', 'missing');
  }
  if (!(await fsApi.isDirectory(resolved).catch(() => false))) {
    throw new StartFolderError('The start folder is not a folder', 'missing');
  }
  for (const root of roots) {
    const realRoot = await fsApi.realpath(root).catch(() => null);
    if (realRoot !== null && isInsideOrEqual(realRoot, resolved, pathApi, platform === 'win32')) {
      return resolved;
    }
  }
  throw new StartFolderError('The start folder must lie inside an open folder or the home folder');
}

function isInsideOrEqual(root: string, candidate: string, pathApi: typeof path.posix, ignoreCase: boolean): boolean {
  const a = ignoreCase ? root.toLowerCase() : root;
  const b = ignoreCase ? candidate.toLowerCase() : candidate;
  const relative = pathApi.relative(a, b);
  return relative === '' || (!relative.startsWith('..') && !pathApi.isAbsolute(relative));
}
