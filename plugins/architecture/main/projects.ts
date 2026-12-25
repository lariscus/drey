import { realpathSync } from 'node:fs';
import path from 'node:path';
import type { VaultStatus } from '../../../shared/plugin-api/vault-types';
import type { Project } from '../shared/messages';
import { askGit } from './git';

const same = (folder: string): string => (process.platform === 'win32' ? path.resolve(folder).toLowerCase() : path.resolve(folder));

/** Git answers with the real path, and the folder may be named by a link to it. */
const real = (folder: string): string => {
  try {
    return realpathSync.native(folder);
  } catch {
    return path.resolve(folder);
  }
};

/** The repositories of the open workspace: the only places this plugin reads. */
export class Projects {
  constructor(
    private readonly folders: () => Promise<readonly VaultStatus[]>,
    private readonly log: (line: string) => void = () => undefined,
  ) {}

  async list(): Promise<readonly Project[]> {
    const sources = (await this.folders()).filter(({ kind, exists }) => exists && kind !== 'reference').sort((a, b) => Number(a.notes === true) - Number(b.notes === true));
    const asked = await Promise.allSettled(sources.map(async ({ id, name, path: folder }) => ({ id, name, folder, root: await askGit(folder, 'rev-parse', '--show-toplevel') })));
    const found = asked.flatMap((one) => (one.status === 'fulfilled' ? [one.value] : []));
    // One folder git gives no answer for does not take the others away. Without any other, "no repository" would be a guess.
    if (found.length < asked.length) {
      this.log(`architecture: git gave no answer for ${asked.length - found.length} of ${asked.length} folders`);
      if (!found.some(({ root }) => root !== null && root !== '')) {
        throw new Error('Git gave no answer.');
      }
    }
    const byRoot = new Map<string, Project>();
    for (const { id, name, folder, root } of found) {
      if (root !== null && root !== '') {
        const known = byRoot.get(same(root)) ?? { name, root: path.resolve(root), folders: [] };
        const folders = [...known.folders, { vaultId: id, path: path.relative(real(root), real(folder)).split(path.sep).join('/') }];
        byRoot.set(same(root), { ...known, folders: folders.sort((a, b) => b.path.length - a.path.length) });
      }
    }
    return [...byRoot.values()];
  }

  async find(root: unknown): Promise<Project | undefined> {
    return typeof root === 'string' ? (await this.list()).find((one) => same(one.root) === same(root)) : undefined;
  }

  /** The project a file of a folder in Files belongs to. Of a folder without a repository it is the only one there is, if so. */
  async ofFolder(vaultId: unknown): Promise<Project | undefined> {
    const folder = (await this.folders()).find(({ id }) => id === vaultId);
    const root = folder === undefined ? null : await askGit(folder.path, 'rev-parse', '--show-toplevel');
    const all = await this.list();
    return root === null || root === '' ? (all.length === 1 ? all[0] : undefined) : all.find((one) => same(one.root) === same(root));
  }

  /** The folder a request names; it fails for any other than a repository of the open workspace. */
  async rootOf(root: unknown): Promise<string> {
    const project = await this.find(root);
    if (project === undefined) {
      throw new Error('This folder is no repository of the open workspace.');
    }
    return project.root;
  }
}
