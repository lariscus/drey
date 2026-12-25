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

  /** The folder a request names; it fails for any other than a repository of the open workspace. */
  async rootOf(root: unknown): Promise<string> {
    const project = await this.find(root);
    if (project === undefined) {
      throw new Error('This folder is no repository of the open workspace.');
    }
    return project.root;
  }
}
