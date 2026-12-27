/**
 * The repository tools (req-611; review O-2): `repo_list`, `repo_grep`,
 * `repo_read`, `git_log` over the repositories of the open workspace, read-only, in the base so the
 * Assistant has them on a notes-only install. The host offers them where a call opts in and the
 * workspace lists repositories (`electron/plugin-host/plugin-context.ts`), inside the one tool loop
 * (ADR-0071). Every result enters the model's context inside an *untrusted: repo* block (req-540);
 * a refusal or a failure is an `Error: …` the model can act on.
 */
import type { ToolSpec } from '../llm';
import { untrustedResult } from '../llm';
import { GIT_LOG, REPO_GREP, REPO_LIST, REPO_READ, REPO_TOOL_NAMES, repoToolSpecs } from './defs';
import { gitLog, repoGrep, repoList, repoRead, type RepoAnswer } from './repo-ops';
import { RepoRefusal, realPlace, repoOf } from './repo-paths';
import { foreignFoldersIn, foreignLabel, foreignWithin } from '../vault-tools';
import type { RepoCall, RepoHost, RepoRef } from './types';

function isAbort(error: unknown, signal: AbortSignal | undefined): boolean {
  return signal?.aborted === true || (error instanceof Error && error.name === 'AbortError');
}

function argsOf(argsJson: string): Readonly<Record<string, unknown>> | null {
  try {
    const parsed: unknown = JSON.parse(argsJson === '' ? '{}' : argsJson);
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/**
 * The folders with text from others a call showed something of, each path judged by its name and where it really lies;
 * every marked one where it cannot be told what was shown. The files of a commit are named as they were, so by name.
 */
async function foreignOf(host: RepoHost, repo: RepoRef, name: string, { shown }: RepoAnswer): Promise<readonly string[]> {
  const marks = repo.foreign;
  if (marks === undefined) {
    return [];
  }
  const folders = new Set<string>(shown === null ? foreignFoldersIn(marks) : []);
  for (const path of new Set(shown ?? [])) {
    const folder = foreignWithin(marks, path) ?? (name === GIT_LOG ? null : foreignWithin(marks, (await realPlace(host, repo, path)) ?? path));
    if (folder !== null) {
      folders.add(folder);
    }
  }
  return [...folders].map((one) => foreignLabel(repo.name, one));
}

export class RepoTools {
  constructor(private readonly host: RepoHost) {}

  /** Whether a tool name is one of these. */
  static owns(name: string): boolean {
    return REPO_TOOL_NAMES.includes(name);
  }

  /** The definitions for a call; none when the workspace lists no repository. */
  specs(repos: readonly RepoRef[]): ToolSpec[] {
    return repos.length === 0 ? [] : repoToolSpecs(repos);
  }

  /** Runs one call; the text is the tool result. A cancelled call rejects so the loop lets it through. */
  async run(name: string, argsJson: string, repos: readonly RepoRef[], call?: AbortSignal | RepoCall): Promise<string> {
    return (await this.runResult(name, argsJson, repos, call)).text;
  }

  /** {@link run}'s text, whether the call was let through on a repository that holds a *Private* folder, the folders with text from others it read, the vault the repository is, and the folders the text speaks of without naming a file. */
  async runResult(name: string, argsJson: string, repos: readonly RepoRef[], call?: AbortSignal | RepoCall): Promise<{ readonly text: string; readonly private?: true; readonly foreign?: readonly string[]; readonly vault?: string; readonly folders?: readonly string[] }> {
    const { signal, resultChars }: RepoCall = call instanceof AbortSignal ? { signal: call } : (call ?? {});
    const args = argsOf(argsJson);
    if (args === null) {
      return { text: `Error: the arguments of ${name} are not a JSON object.` };
    }
    try {
      const repo = repoOf(repos, args['repo']);
      const answer = await this.dispatch(name, repo, args, { signal, resultChars });
      const where = typeof args['path'] === 'string' && args['path'].trim() !== '' ? `${repo.name}/${args['path'].trim()}` : repo.name;
      const foreign = await foreignOf(this.host, repo, name, answer);
      return { text: untrustedResult('repo', where, answer.text, resultChars), ...(repo.private === true ? { private: true as const } : {}), ...(foreign.length > 0 ? { foreign } : {}), ...(repo.vaultId === undefined ? {} : { vault: repo.vaultId }), ...(answer.folders === undefined ? {} : { folders: answer.folders }) };
    } catch (error) {
      if (isAbort(error, signal)) {
        throw error;
      }
      if (error instanceof RepoRefusal) {
        return { text: `Error: ${error.message}` };
      }
      return { text: `Error: ${name} failed — ${error instanceof Error ? error.message : String(error)}` };
    }
  }

  private dispatch(name: string, repo: RepoRef, args: Readonly<Record<string, unknown>>, { signal, resultChars }: RepoCall): Promise<RepoAnswer> {
    switch (name) {
      case REPO_LIST:
        return repoList(this.host, repo, args, signal);
      case REPO_GREP:
        return repoGrep(this.host, repo, args, signal);
      case REPO_READ:
        return repoRead(this.host, repo, args, resultChars);
      case GIT_LOG:
        return gitLog(this.host, repo, args, signal);
      default:
        return Promise.reject(new RepoRefusal(`there is no tool "${name}".`));
    }
  }
}
