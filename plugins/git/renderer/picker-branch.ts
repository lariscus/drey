import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import type { GitBranch } from '../shared/status.js';
import { mountBranchList, type BranchListSpec } from './branch-list.js';
import { branchRows, switchBlocked, type BranchRow } from './branch-rows.js';
import { messageOf } from './dom.js';
import type { RepoCommands } from './repo-commands.js';
import type { OkVault } from './repo-model.js';
import type { RepoSession } from './repo-session.js';

type BranchMode = 'switch' | 'merge';

/** The branches of `vault`, or null after saying why git could not list them. */
async function branchesOf(api: DreyPluginApi, vault: OkVault): Promise<GitBranch[] | null> {
  try {
    return (await api.backend.invoke('branches', { vaultId: vault.vaultId, subPath: vault.subPath })) as GitBranch[];
  } catch (error) {
    await api.ui.showMessage(messageOf(error), api.i18n.t('git.dialog.git'));
    return null;
  }
}

/** Switches to the branch of a row, creates it, or opens the folder it is checked out in. */
async function follow(api: DreyPluginApi, session: RepoSession, vaultId: string, row: BranchRow): Promise<void> {
  if (row.kind === 'folder') {
    await api.backend
      .invoke('openBranchFolder', { vaultId, name: row.branch.name })
      .catch((error: unknown) => api.ui.showMessage(messageOf(error), api.i18n.t('git.dialog.git')));
  } else if (row.kind === 'create') {
    await session.run(api.i18n.t('git.busy.creating_branch'), 'createBranch', { vaultId, name: row.name });
  } else if (!row.branch.current && (await session.cleanTabsOrExplain(vaultId, 'switch_branch'))) {
    const { name, remote } = row.branch;
    await session.run(api.i18n.t('git.busy.switching_branch'), 'checkout', { vaultId, name, remote });
  }
}

/** The list of branches to switch `vault` to, for the picker and the menu in Files; null after saying why there is none. */
async function switchList(api: DreyPluginApi, session: RepoSession, vault: OkVault, close: () => void): Promise<BranchListSpec | null> {
  const branches = await branchesOf(api, vault);
  if (branches === null) {
    return null;
  }
  const titles = api.files.branchTitles({ vaultId: vault.vaultId, root: vault.root });
  const blocked = switchBlocked(api.i18n, vault, session.state.busy);
  return {
    label: api.i18n.t('git.branch_picker.filter_switch'),
    rows: (query) => branchRows(api.i18n, { branches, titles, query, mode: 'switch', blocked }),
    choose: (row) => {
      close();
      void follow(api, session, vault.vaultId, row);
    },
    close,
  };
}

/**
 * The branch picker: a filter field over the branch list. `switch`
 * checks a branch out or creates the typed name; `merge` merges the
 * chosen branch into the current one. `of`: the repository, else the shown one.
 */
export async function openBranchPicker(
  api: DreyPluginApi,
  session: RepoSession,
  commands: RepoCommands,
  mode: BranchMode = 'switch',
  of?: OkVault,
): Promise<void> {
  const vault = of ?? session.currentOk();
  if (vault === null || session.state.busy !== null) {
    return;
  }
  let close: () => void = () => undefined;
  const list = mode === 'switch' ? await switchList(api, session, vault, () => close()) : await mergeList(api, vault, commands, () => close());
  if (list !== null) {
    close = api.ui.showModal((box) => {
      box.classList.add('git-branches');
      mountBranchList(api, box, list);
    });
  }
}

async function mergeList(api: DreyPluginApi, vault: OkVault, commands: RepoCommands, close: () => void): Promise<BranchListSpec | null> {
  const branches = await branchesOf(api, vault);
  if (branches === null) {
    return null;
  }
  const titles = api.files.branchTitles({ vaultId: vault.vaultId, root: vault.root });
  return {
    label: api.i18n.t('git.branch_picker.filter_merge'),
    rows: (query) => branchRows(api.i18n, { branches, titles, query, mode: 'merge', blocked: null }),
    choose: (row) => {
      close();
      if (row.kind === 'branch') {
        void commands.mergeBranch(row.branch.name);
      }
    },
    close,
  };
}

/** The menu that stands open under a folder's branch in Files; one at a time. */
let openMenu: { readonly anchor: HTMLElement; readonly close: () => void } | null = null;

/** Room a menu keeps at least; with less below its anchor it moves up. */
const MIN_HEIGHT = 200;
const EDGE = 8;

/** The menu that switches the branch of one folder in Files, under the branch it was opened on; a second click closes it. */
export async function openBranchMenu(api: DreyPluginApi, session: RepoSession, vault: OkVault, anchor: HTMLElement): Promise<void> {
  const again = openMenu?.anchor === anchor;
  openMenu?.close();
  if (again) {
    return;
  }
  const menu = document.createElement('div');
  const outside = (event: Event): void => {
    const target = event.target as Node;
    if (!menu.contains(target) && !anchor.contains(target)) {
      close();
    }
  };
  const close = (): void => {
    menu.remove();
    window.removeEventListener('mousedown', outside, true);
    window.removeEventListener('blur', close);
    anchor.removeAttribute('aria-expanded');
    if (openMenu?.close === close) {
      openMenu = null;
    }
  };
  openMenu = { anchor, close };
  const list = await switchList(api, session, vault, close);
  if (openMenu?.close !== close) {
    return; // closed, or another one opened, while git answered
  }
  if (list === null) {
    close();
    return;
  }
  menu.className = 'git-menu git-branch-menu';
  menu.setAttribute('role', 'dialog');
  menu.setAttribute('aria-label', api.i18n.t('git.branch.switch'));
  mountBranchList(api, menu, list);
  document.body.append(menu);
  api.ui.holdOverlay(menu, close);
  place(menu, anchor);
  anchor.setAttribute('aria-expanded', 'true');
  window.addEventListener('mousedown', outside, true);
  window.addEventListener('blur', close);
}

/** Under the anchor, its right edge on the anchor's, as far down as the window goes. */
function place(menu: HTMLElement, anchor: HTMLElement): void {
  const box = anchor.getBoundingClientRect();
  const top = Math.min(box.bottom + 2, window.innerHeight - MIN_HEIGHT - EDGE);
  menu.style.top = `${top}px`;
  menu.style.maxHeight = `${window.innerHeight - top - EDGE}px`;
  menu.style.left = `${Math.max(EDGE, Math.min(box.right - menu.offsetWidth, window.innerWidth - menu.offsetWidth - EDGE))}px`;
}

/** Closes the menu in Files, when the plugin ends. */
export function closeBranchMenu(): void {
  openMenu?.close();
}
