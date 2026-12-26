/** The fields of a report's card and its two buttons, over one `ReportModel`. It changes in place and draws nothing anew. */
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import { el } from './dom.js';
import { openFolderList } from './report-folders.js';
import type { FolderChoice, ReportModel } from './report-model.js';

type CardApi = Pick<DreyPluginApi, 'i18n' | 'ui'>;

export function buttonOf(label: string, run: () => void): HTMLButtonElement {
  const button = el('button', 'target-card-btn', label) as HTMLButtonElement;
  button.type = 'button';
  button.addEventListener('click', run);
  return button;
}

/** The fields and the two buttons. */
export class ReportForm {
  readonly node = el('div', 'report-card');
  private readonly folder = el('button', 'report-folder') as HTMLButtonElement;
  private readonly name = el('input', 'report-name') as HTMLInputElement;
  private readonly nameNote = el('p', 'report-note');
  private readonly reads = el('p', 'report-reads');
  private readonly problem = el('p', 'report-problem status-error');
  private readonly leave: HTMLButtonElement;
  private readonly file: HTMLButtonElement;

  constructor(
    private readonly api: CardApi,
    private readonly model: ReportModel,
  ) {
    const { t } = api.i18n;
    this.folder.type = 'button';
    this.folder.setAttribute('aria-haspopup', 'listbox');
    this.folder.addEventListener('click', () => this.chooseFolder());
    this.name.type = 'text';
    this.name.value = model.name;
    this.name.setAttribute('aria-label', t('assistant.report.name'));
    this.name.addEventListener('input', () => void model.rename(this.name.value));
    this.name.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.isComposing) {
        event.preventDefault();
        void model.file();
      }
    });
    this.nameNote.setAttribute('role', 'status');
    this.problem.setAttribute('role', 'alert');
    this.leave = buttonOf(t(model.answer ? 'assistant.report.cancel' : 'assistant.report.keep'), () => (model.answer ? model.shut() : void model.keep()));
    this.file = buttonOf('', () => void model.file());
    this.file.classList.add('primary');
    const why = model.look?.why;
    const actions = el('div', 'view-card-actions');
    actions.append(this.leave, this.file);
    this.node.append(
      el('div', 'report-title', t('assistant.report.title')),
      rowOf(t('assistant.report.folder'), this.folder, why === undefined ? null : el('p', 'report-note', why)),
      rowOf(t('assistant.report.name'), this.name, this.nameNote),
      this.reads,
      this.problem,
      actions,
    );
  }

  focus(): void {
    this.name.focus();
    this.name.select();
  }

  update(): void {
    const { api, model } = this;
    const { t } = api.i18n;
    const chosen = model.chosen();
    const label = chosen === null ? model.folder.path : this.labelOf(chosen);
    this.folder.replaceChildren(api.ui.icon('folder'), el('span', 'report-folder-path', label), ...(chosen?.fresh === true ? [el('span', 'report-folder-new', t('assistant.report.new_folder'))] : []), api.ui.icon('chevron-down'));
    this.folder.setAttribute('aria-label', `${t('assistant.report.folder')}: ${label}`);
    this.folder.disabled = model.phase === 'busy' || model.look === null;
    this.name.disabled = model.phase === 'busy';
    show(this.nameNote, NAME_NOTES[model.state] === null || model.look === null ? '' : t(NAME_NOTES[model.state]!));
    show(this.reads, this.readsLine());
    show(this.problem, model.problem ?? '');
    this.file.textContent = t(model.state === 'taken' ? 'assistant.report.add' : 'assistant.report.create');
    this.file.disabled = !model.mayFile();
    this.leave.disabled = model.phase === 'busy';
  }

  /** What the conversation read before the text was written (ADR-0141, ADR-0152): said before the click, which is the yes. */
  private readsLine(): string {
    const { look } = this.model;
    const { t } = this.api.i18n;
    return [
      ...(look !== null && look.foreign.length > 0 ? [t('assistant.report.foreign', { sources: look.foreign.join(', ') })] : []),
      ...(look?.private === true ? [t('assistant.report.private')] : []),
    ].join(' ');
  }

  private chooseFolder(): void {
    const { model } = this;
    openFolderList(this.api, this.folder, { folders: model.folders(), chosen: model.chosen(), label: (one) => this.labelOf(one), pick: (one) => void model.pick(one) });
  }

  /** The folder's path; the vault's name for its top level, and before the path where there are several vaults. */
  private labelOf(folder: FolderChoice): string {
    const several = new Set(this.model.folders().map((one) => one.vaultId)).size > 1;
    return folder.path === '' ? folder.vault : several ? `${folder.vault}/${folder.path}` : folder.path;
  }
}

const NAME_NOTES = { free: null, taken: 'assistant.report.taken', closed: 'assistant.report.closed', invalid: 'assistant.report.invalid' } as const;

function show(node: HTMLElement, text: string): void {
  node.textContent = text;
  node.hidden = text === '';
}

function rowOf(label: string, field: HTMLElement, note: HTMLElement | null): HTMLElement {
  const row = el('div', 'report-row');
  const cell = el('div', 'report-field');
  cell.append(field, ...(note === null ? [] : [note]));
  row.append(el('span', 'report-label', label), cell);
  return row;
}
