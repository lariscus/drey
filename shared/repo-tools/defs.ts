/**
 * The repository tools as a model sees them (req-611): names, descriptions, parameters. Prompt
 * text. The
 * repository names of the open workspace are the `repo` parameter's choices, so the definitions are
 * built per call (`repoToolSpecs`). What cuts across tools stays in the assistant's system prompt.
 */
import type { ToolSpec } from '../llm';
import type { RepoRef } from './types';

export const REPO_LIST = 'repo_list';
export const REPO_GREP = 'repo_grep';
export const REPO_READ = 'repo_read';
export const GIT_LOG = 'git_log';

export const REPO_TOOL_NAMES: readonly string[] = [REPO_LIST, REPO_GREP, REPO_READ, GIT_LOG];

function repoParam(repos: readonly RepoRef[]): Record<string, unknown> {
  const names = repos.map((repo) => repo.name);
  return {
    type: 'string',
    enum: names,
    description: names.length === 1 ? `The repository. Leave it out: there is only "${names[0]}".` : `The repository: one of ${names.map((name) => `"${name}"`).join(', ')}.`,
  };
}

const PATH_IN_REPO = { type: 'string', description: 'A path relative to the repository root, forward slashes (e.g. "src/app").' };

/** The four definitions for a call whose workspace has these repositories (at least one). */
export function repoToolSpecs(repos: readonly RepoRef[]): ToolSpec[] {
  const repo = repoParam(repos);
  const required = repos.length === 1 ? [] : ['repo'];
  return [
    {
      name: REPO_LIST,
      description:
        "List the files of a code repository of the open workspace: tracked files and new ones git does not ignore. Read-only. Pass `path` to list one folder and `glob` to filter by name. Many files come back as folders with file counts: list one of them next. Keys, credentials, git internals, installed dependencies and binaries are never listed.",
      again: true,
      parameters: {
        type: 'object',
        properties: { repo, path: PATH_IN_REPO, glob: { type: 'string', description: 'Name pattern, e.g. "*.ts", "src/**/*.spec.ts". `*` stays inside one folder, `**` crosses folders.' } },
        required,
      },
    },
    {
      name: REPO_GREP,
      description:
        'Search the text of a code repository of the open workspace with git grep. Read-only. `query` is matched as written (upper or lower case alike); set `regex` to treat it as a regular expression (POSIX extended). `path` restricts to a folder or one file. Returns `path:line: text` per matching line, the first 100. Read a hit in context with repo_read.',
      again: true,
      parameters: {
        type: 'object',
        properties: {
          repo,
          query: { type: 'string', description: 'The text to find.' },
          regex: { type: 'boolean', description: 'Treat `query` as a regular expression. Default false.' },
          path: PATH_IN_REPO,
        },
        required: [...required, 'query'],
      },
    },
    {
      name: REPO_READ,
      description:
        'Read a text file of a code repository of the open workspace, with line numbers. Read-only. A long file comes back in parts: pass `offset` (the first line, 1-based) and `limit` (how many lines) for the next one. Keys, credentials, git internals, installed dependencies and binaries are never read.',
      again: true,
      parameters: {
        type: 'object',
        properties: {
          repo,
          path: { type: 'string', description: 'The file, relative to the repository root.' },
          offset: { type: 'number', description: 'The first line to read, 1-based. Default 1.' },
          limit: { type: 'number', description: 'How many lines. Default as many as fit into one answer.' },
        },
        required: [...required, 'path'],
      },
    },
    {
      name: GIT_LOG,
      description:
        "The commit history of a code repository of the open workspace, newest first: short hash, date, author, subject. Read-only. `path` restricts to the commits that touched a file or folder; `query` to those whose message contains it. Returns 20 commits, `limit` up to 50.",
      again: true,
      parameters: {
        type: 'object',
        properties: {
          repo,
          path: PATH_IN_REPO,
          query: { type: 'string', description: 'Text the commit message must contain.' },
          limit: { type: 'number', description: 'How many commits, at most 50. Default 20.' },
        },
        required,
      },
    },
  ];
}
