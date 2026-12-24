import type { DreyPluginApi, FilesContextMenuItem, FilesContextMenuTarget, FilesRootItem } from '../../../shared/plugin-api/renderer';
import type { GitChange } from '../shared/status.js';
import { openFileHistory } from './dialog-file-history.js';
import { formatWhen } from './dom.js';
import { openBranchMenu, openBranchPicker } from './picker-branch.js';
import type { RepoCommands } from './repo-commands.js';
import { branchLabel, branchTooltip, syncBadge, type OkVault } from './repo-model.js';
import type { RepoSession } from './repo-session.js';

/** The git plugin's part in the Files panel: the branch on a repository's row, and the rows of the context menus. */

/** Shows the branch of every folder that is a repository on its row, as the pushed states say; returns the undo. */
export function showBranches(api: DreyPluginApi, session: RepoSession): () => void {
  let drawn: readonly unknown[] | null = null;
  let shown = new Set<string>();
  const draw = (): void => {
    if (session.state.vaults === drawn) {
      return;
    }
    drawn = session.state.vaults;
    // A repository found below a folder has no row of its own.
    const repos = session.okVaults().filter((repo) => !repo.discovered);
    for (const repo of repos) {
      api.files.setRootItem(repo.vaultId, branchItem(api, session, repo));
    }
    const now = new Set(repos.map((repo) => repo.vaultId));
    for (const gone of [...shown].filter((id) => !now.has(id))) {
      api.files.setRootItem(gone, null);
    }
    shown = now;
  };
  draw();
  return session.subscribe(draw);
}

function branchItem(api: DreyPluginApi, session: RepoSession, repo: OkVault): FilesRootItem {
  const { branch, head, ahead, behind } = repo.status;
  return {
    icon: 'git-branch',
    text: branchLabel(api.i18n, branch, head),
    detail: syncBadge(ahead, behind),
    title: branchTooltip(api.i18n, repo, formatWhen),
    open: (anchor) => void openBranchMenu(api, session, repo, anchor),
  };
}

/** The repository a file of the folder lies in: the folder's own, else the innermost one found below it. */
function repoOfFile(session: RepoSession, vaultId: string, path: string): OkVault | null {
  const repos = session.okVaults().filter((repo) => repo.vaultId === vaultId && (!repo.discovered || path.startsWith(`${repo.subPath}/`)));
  return repos.sort((a, b) => b.subPath.length - a.subPath.length)[0] ?? null;
}

interface FileState {
  readonly repo: OkVault;
  readonly unstaged: GitChange | undefined;
  readonly staged: boolean;
  readonly conflict: boolean;
  /** Its tab holds text that is not saved. */
  readonly unsaved: boolean;
}

function stateOf(session: RepoSession, repo: OkVault, path: string): FileState {
  const at = (changes: readonly GitChange[]): GitChange | undefined => changes.find((change) => change.path === path);
  return {
    repo,
    unstaged: at(repo.status.unstaged),
    staged: at(repo.status.staged) !== undefined,
    conflict: at(repo.status.conflicts) !== undefined,
    unsaved: session.dirtyDocs(repo.vaultId).some((doc) => doc.path === path),
  };
}

function compareOff(api: DreyPluginApi, file: FileState): string | null {
  if (file.unstaged?.kind === 'untracked') {
    return api.i18n.t('git.files.untracked');
  }
  return file.unstaged === undefined && !file.staged && !file.conflict && !file.unsaved ? api.i18n.t('git.files.no_changes') : null;
}

/** Why the changes of the file cannot be discarded here, or null. */
function discardOff(api: DreyPluginApi, session: RepoSession, file: FileState): string | null {
  const { repo } = file;
  if (session.state.readOnly.has(repo.vaultId)) {
    return api.i18n.t('git.files.read_only');
  }
  if (repo.discovered) {
    return api.i18n.t('git.files.found');
  }
  if (repo.managedBy !== null) {
    return api.i18n.t('git.files.managed', { plugin: repo.managedBy });
  }
  if (file.conflict) {
    return api.i18n.t('git.files.conflict');
  }
  if (file.unstaged !== undefined) {
    return session.state.busy;
  }
  return api.i18n.t(file.staged ? 'git.files.staged_only' : file.unsaved ? 'git.files.unsaved_only' : 'git.files.no_changes');
}

const row = (label: string, off: string | null, run: () => void): FilesContextMenuItem => ({ label, run, ...(off === null ? {} : { disabled: true, title: off }) });

/** What Git adds to a right-click in Files: on a file compare, history and discard, on a folder's own row the branch. */
export function filesMenu(api: DreyPluginApi, session: RepoSession, commands: RepoCommands, target: FilesContextMenuTarget): readonly FilesContextMenuItem[] {
  const { vaultId, path } = target;
  const { t } = api.i18n;
  if (target.type === 'directory') {
    const own = session.okVaults().find((repo) => repo.vaultId === vaultId && !repo.discovered);
    if (path !== '' || own === undefined) {
      return [];
    }
    const off = session.state.readOnly.has(vaultId) ? t('git.files.read_only') : session.state.busy;
    return [row(t('git.files.switch'), off, () => void openBranchPicker(api, session, commands, 'switch', own))];
  }
  const repo = repoOfFile(session, vaultId, path);
  if (repo === null) {
    return [];
  }
  const file = stateOf(session, repo, path);
  const change = file.unstaged;
  return [
    row(t('git.files.compare'), compareOff(api, file), () => void commands.compareWithHead(repo, path)),
    row(t('git.menu.history'), change?.kind === 'untracked' ? t('git.files.untracked') : null, () => void openFileHistory(api, session, { repo, path })),
    row(t('git.files.discard'), discardOff(api, session, file), () => void (change === undefined ? undefined : commands.discard(change, repo))),
  ];
}
