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
import { gitLog, repoGrep, repoList, repoRead } from './repo-ops';
import { RepoRefusal, repoOf } from './repo-paths';
import { foreignFoldersIn, foreignLabel, foreignWithin } from '../vault-tools';
import type { RepoHost, RepoRef } from './types';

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

/** What a call read of folders with text from others: the folder of the file it read, else every marked one it may have shown. */
function foreignOf(name: string, repo: RepoRef, args: Readonly<Record<string, unknown>>): readonly string[] {
  if (repo.foreign === undefined) {
    return [];
  }
  const folder = name === REPO_READ && typeof args['path'] === 'string' ? foreignWithin(repo.foreign, args['path']) : null;
  const folders = name === REPO_READ ? (folder === null ? [] : [folder]) : foreignFoldersIn(repo.foreign);
  return folders.map((one) => foreignLabel(repo.name, one));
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
  async run(name: string, argsJson: string, repos: readonly RepoRef[], signal?: AbortSignal): Promise<string> {
    return (await this.runResult(name, argsJson, repos, signal)).text;
  }

  /** {@link run}'s text, whether the call was let through on a repository that holds a *Private* folder, and the folders with text from others it read. */
  async runResult(name: string, argsJson: string, repos: readonly RepoRef[], signal?: AbortSignal): Promise<{ readonly text: string; readonly private?: true; readonly foreign?: readonly string[] }> {
    const args = argsOf(argsJson);
    if (args === null) {
      return { text: `Error: the arguments of ${name} are not a JSON object.` };
    }
    try {
      const repo = repoOf(repos, args['repo']);
      const text = await this.dispatch(name, repo, args, signal);
      const where = typeof args['path'] === 'string' && args['path'].trim() !== '' ? `${repo.name}/${args['path'].trim()}` : repo.name;
      const foreign = foreignOf(name, repo, args);
      return { text: untrustedResult('repo', where, text), ...(repo.private === true ? { private: true as const } : {}), ...(foreign.length > 0 ? { foreign } : {}) };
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

  private dispatch(name: string, repo: RepoRef, args: Readonly<Record<string, unknown>>, signal: AbortSignal | undefined): Promise<string> {
    switch (name) {
      case REPO_LIST:
        return repoList(this.host, repo, args, signal);
      case REPO_GREP:
        return repoGrep(this.host, repo, args, signal);
      case REPO_READ:
        return repoRead(this.host, repo, args);
      case GIT_LOG:
        return gitLog(this.host, repo, args, signal);
      default:
        return Promise.reject(new RepoRefusal(`there is no tool "${name}".`));
    }
  }
}
