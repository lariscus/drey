import path from 'node:path';
import type { VaultStatus } from '../../../shared/plugin-api/vault-types';
import type { Project } from '../shared/messages';
import { askGit } from './git';

const same = (folder: string): string => (process.platform === 'win32' ? path.resolve(folder).toLowerCase() : path.resolve(folder));

/** The repositories of the open workspace: the only places this plugin reads. */
export class Projects {
  constructor(private readonly folders: () => Promise<readonly VaultStatus[]>) {}

  async list(): Promise<readonly Project[]> {
    const sources = (await this.folders()).filter(({ kind, exists }) => exists && kind !== 'reference').sort((a, b) => Number(a.notes === true) - Number(b.notes === true));
    const found = await Promise.all(sources.map(async ({ name, path: folder }) => ({ name, root: await askGit(folder, 'rev-parse', '--show-toplevel') })));
    const byRoot = new Map<string, Project>();
    for (const { name, root } of found) {
      if (root !== null && root !== '' && !byRoot.has(same(root))) {
        byRoot.set(same(root), { name, root: path.resolve(root) });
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
