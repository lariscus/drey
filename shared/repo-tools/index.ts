/**
 * `shared/repo-tools` — the read-only repository tools of the Assistant (req-611): definitions, the
 * deny list and the reads over the `RepoHost` port. The main process builds them over the installed
 * git and the file system (`electron/repo-tools/`). Import from here, not from a file inside.
 */
export { RepoTools } from './repo-tools';
export { REPO_TOOL_NAMES, REPO_LIST, REPO_GREP, REPO_READ, GIT_LOG, repoToolSpecs } from './defs';
export { deniedReason, isReadablePath } from './deny';
export { isRepoReleased } from './repo-gate';
export { REPO_LIMITS } from './types';
export type { GitResult, RepoHost, RepoRef } from './types';
