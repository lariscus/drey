import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import type { BranchRow } from './branch-rows.js';
import { el } from './dom.js';

export interface BranchListSpec {
  /** The filter field's name. */
  readonly label: string;
  readonly rows: (query: string) => readonly BranchRow[];
  readonly choose: (row: BranchRow) => void;
  readonly close: () => void;
}

/** What a row shows: a ticket's branch by its title, the branch name behind it. */
function fillRow(api: DreyPluginApi, node: HTMLElement, row: BranchRow): void {
  if (row.kind === 'create') {
    node.append(api.ui.icon('plus'), el('span', 'name', api.i18n.t('git.branch_picker.create', { name: row.name })));
    return;
  }
  if (row.kind === 'folder') {
    node.classList.add('of-ticket');
    node.append(api.ui.icon('folder'), el('span', 'name', api.i18n.t('git.branch_picker.open_folder')));
    return;
  }
  const { branch, title, hint } = row;
  node.append(api.ui.icon(branch.current ? 'check' : 'git-branch'), el('span', 'name', title ?? branch.name));
  const behind = [title === null ? null : branch.name, hint].filter((text) => text !== null).join(' · ');
  if (behind !== '') {
    node.append(el('span', 'hint', behind));
  }
  node.title = [title, branch.name].filter((text) => text !== null).join('\n');
}

/** A filter field over a list of branches, worked by keyboard and mouse; a row that cannot be used is grey and says why. */
export function mountBranchList(api: DreyPluginApi, box: HTMLElement, spec: BranchListSpec): void {
  const input = el('input', 'git-branch-filter');
  input.type = 'text';
  input.setAttribute('aria-label', spec.label);
  input.placeholder = spec.label;
  const list = el('div', 'git-branch-list');
  list.setAttribute('role', 'listbox');
  box.append(input, list);

  let rows: readonly BranchRow[] = [];
  let cursor = 0;
  const choose = (row: BranchRow | undefined): void => {
    if (row !== undefined && row.off === null) {
      spec.choose(row);
    }
  };
  const mark = (): void => {
    [...list.querySelectorAll('.git-branch')].forEach((node, i) => {
      node.classList.toggle('on', i === cursor);
      node.setAttribute('aria-selected', String(i === cursor));
      if (i === cursor) {
        node.scrollIntoView?.({ block: 'nearest' });
      }
    });
  };
  const render = (): void => {
    rows = spec.rows(input.value.trim());
    cursor = 0;
    list.replaceChildren(...(rows.length === 0 ? [el('p', 'git-empty', api.i18n.t('git.branch_picker.none'))] : []));
    for (const row of rows) {
      const node = el('button', 'git-branch');
      node.type = 'button';
      node.tabIndex = -1;
      node.setAttribute('role', 'option');
      fillRow(api, node, row);
      if (row.off !== null) {
        // Not `disabled`: the reason must be readable, by the pointer and by the arrow keys.
        node.setAttribute('aria-disabled', 'true');
        node.title = [node.title, row.off].filter((text) => text !== '').join('\n');
      }
      node.addEventListener('click', () => choose(row));
      list.append(node);
    }
    mark();
  };
  input.addEventListener('input', render);
  input.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      cursor = Math.max(0, Math.min(rows.length - 1, cursor + (event.key === 'ArrowDown' ? 1 : -1)));
      mark();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      choose(rows[cursor]);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      spec.close();
    }
  });
  render();
  queueMicrotask(() => input.focus());
}
