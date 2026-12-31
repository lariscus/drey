/** What a model may give a pipeline call, checked by code before anything of it reaches a program (ADR-0065: no free arguments). */
import type { AbilityArgs, AbilityFile } from '../../../../shared/plugin-api';
import { isPlausibleBranchName } from '../../shared/status';

/** A repository of the workspace that has a remote. */
export interface PipelineRepo {
  readonly vaultId: string;
  /** As the owner sees it: the name of its folder in the workspace, or its place below one. */
  readonly name: string;
  readonly root: string;
  /** Its place inside the vault, '' for the vault's own. */
  readonly subPath: string;
}

/** A call that cannot be made as it was written; the message says how to write it. */
export class AskedWrongly extends Error {}

/** The number of a run or a job; undefined where none was given. */
export function idIn(args: AbilityArgs, key: 'run' | 'job' | 'part'): number | undefined {
  const value = args[key];
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) {
    throw new AskedWrongly(`\`${key}\` is a whole number above 0.`);
  }
  return value;
}

export function neededId(args: AbilityArgs, key: 'run' | 'job'): number {
  const value = idIn(args, key);
  if (value === undefined) {
    throw new AskedWrongly(`Give \`${key}\`: its id stands in what git_pipeline answered before.`);
  }
  return value;
}

export function branchIn(args: AbilityArgs): string | undefined {
  const { branch } = args;
  if (branch === undefined || branch === null || branch === '') {
    return undefined;
  }
  if (typeof branch !== 'string' || !isPlausibleBranchName(branch)) {
    throw new AskedWrongly('`branch` is the name of one branch or tag, as Git writes it.');
  }
  return branch;
}

/** The repository he means: the named one, or the only one there is. */
export function repoIn(args: AbilityArgs, repos: readonly PipelineRepo[]): PipelineRepo {
  const names = repos.map(({ name }) => JSON.stringify(name)).join(', ');
  if (repos.length === 0) {
    throw new AskedWrongly('No folder this chat reaches is a Git repository with a remote, so there is no pipeline to look at.');
  }
  const { repository } = args;
  const asked = typeof repository === 'string' ? repository.trim().toLowerCase() : '';
  const [found, second] = asked === '' ? repos : repos.filter(({ name }) => name.toLowerCase() === asked);
  if (found === undefined || second !== undefined) {
    throw new AskedWrongly(`Give \`repository\`, one of: ${names}.`);
  }
  return found;
}

/**
 * What the owner's access lists judge an answer by: the place in the repository the pipeline is described in. In a
 * *Private* repository that place is private, so what is told of the pipeline is as well.
 */
export const pipelineFile = ({ vaultId, subPath }: Pick<PipelineRepo, 'vaultId' | 'subPath'>): AbilityFile => ({ vaultId, path: `${subPath === '' ? '' : `${subPath}/`}.github/workflows`, of: 'name' });
