import type { PluginI18nApi } from '../../../shared/plugin-api/renderer';
import type { GitBranch } from '../shared/status.js';
import { branchOptions, type OkVault } from './repo-model.js';
import { foldText } from '../../../shared/section-search/fold.js';

/** One row of a list of branches. `off`: why it cannot be used now, null when it can. */
export type BranchRow =
  | { readonly kind: 'branch'; readonly branch: GitBranch; readonly title: string | null; readonly hint: string | null; readonly off: string | null }
  | { readonly kind: 'folder'; readonly branch: GitBranch; readonly off: string | null }
  | { readonly kind: 'create'; readonly name: string; readonly off: string | null };

export interface BranchListInput {
  readonly branches: readonly GitBranch[];
  /** What branches are about, by the name of the local branch: a branch with a title is a ticket's. */
  readonly titles: ReadonlyMap<string, string>;
  readonly query: string;
  readonly mode: 'switch' | 'merge';
  /** Why no branch can be switched to at all, or null. */
  readonly blocked: string | null;
}

/** The local name of a branch: `origin/x` is `x`. */
const localName = (branch: GitBranch): string => (branch.remote ? branch.name.slice(branch.name.indexOf('/') + 1) : branch.name);

/** Why the branch of `vault` cannot be switched now, or null. */
export function switchBlocked(i18n: PluginI18nApi, vault: OkVault, busy: string | null): string | null {
  if (vault.operation !== null) {
    return i18n.t(vault.operation.kind === 'rebase' ? 'git.branch_picker.rebasing' : 'git.branch_picker.merging');
  }
  return busy;
}

/** The branches first, then the tickets' with the way to their folders, then the remote ones, last the offer to create one. */
export function branchRows(i18n: PluginI18nApi, input: BranchListInput): BranchRow[] {
  const { branches, titles, query, mode, blocked } = input;
  const needle = foldText(query);
  const titleOf = (branch: GitBranch): string | null => titles.get(localName(branch)) ?? null;
  const byTitle = needle === '' ? [] : branches.filter((branch) => !(mode === 'merge' && branch.current) && foldText(titleOf(branch) ?? '').includes(needle));
  const options = branchOptions(branches, query, mode);
  const wanted = new Set([...options.flatMap((option) => ('create' in option ? [] : [option])), ...byTitle]);
  const shown = branches.filter((branch) => wanted.has(branch));

  const branchRow = (branch: GitBranch): BranchRow => {
    // git keeps a branch in one folder at a time; merging it from here is fine.
    const elsewhere = mode === 'switch' && !branch.current && branch.folder !== undefined;
    return {
      kind: 'branch',
      branch,
      title: titleOf(branch),
      hint: branch.remote ? i18n.t('git.branch_picker.remote') : elsewhere ? i18n.t('git.branch_picker.elsewhere_short') : null,
      off: branch.current ? null : elsewhere ? i18n.t('git.branch_picker.elsewhere', { folder: branch.folder ?? '' }) : blocked,
    };
  };
  const ticketRows = (branch: GitBranch): BranchRow[] =>
    mode === 'merge' ? [branchRow(branch)] : [branchRow(branch), { kind: 'folder', branch, off: branch.folder === undefined ? i18n.t('git.branch_picker.no_folder') : null }];

  const plain = shown.filter((branch) => titleOf(branch) === null);
  return [
    ...plain.filter((branch) => !branch.remote).map(branchRow),
    ...shown.filter((branch) => titleOf(branch) !== null).flatMap(ticketRows),
    ...plain.filter((branch) => branch.remote).map(branchRow),
    ...options.flatMap((option): BranchRow[] => ('create' in option ? [{ kind: 'create', name: option.create, off: blocked }] : [])),
  ];
}
