import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import type { FunctionGroup, FunctionRow, Functions } from '../shared/messages';
import { button, el, iconButton, named, setClosed } from './dom';
import type { Find } from './find';
import type { Session } from './session';

/** So many pages are listed: they lead to the others. */
const MOST_PAGES = 8;

export interface PageActions {
  readonly open: (file: string) => void;
  /** Why it cannot be opened; null = it can. */
  readonly closed: (file: string) => string | null;
}

type Listed = 'remarks' | 'gaps';

/** The left side, *What it does*: the functions of the project that have a picture, and under them the search for any component. */
export class Side {
  readonly element = el('nav', 'architecture-side');
  private readonly list = el('div', '');
  private readonly head: HTMLElement;
  private readonly unfold: HTMLButtonElement;
  private readonly upright = el('span', 'architecture-upright');
  /** The lists that are open. */
  private readonly open = new Set<Listed>();
  /** The reader's own choice; null: by the width. */
  private folded: boolean | null = null;
  private isFolded = false;

  constructor(
    private readonly api: DreyPluginApi,
    private readonly session: Session,
    private readonly find: Find,
    private readonly onFold: () => void,
    private readonly onChoose: (id: string) => void,
    private readonly pages: PageActions,
  ) {
    const { t } = api.i18n;
    const { icon } = api.ui;
    this.unfold = iconButton(icon('chevron-right', 16), t('architecture.side.unfold'), () => this.fold(false));
    this.head = el('div', 'architecture-side-head', el('strong', '', t('architecture.side.title')), iconButton(icon('chevron-left', 16), t('architecture.side.fold'), () => this.fold(true)));
    this.element.append(this.unfold, this.upright, this.head, this.list, find.element);
  }

  /** `isTight`: there is little room, so it gives way to a picture unless the reader wants it. */
  draw(isTight: boolean): void {
    this.isFolded = this.folded ?? (isTight && this.session.look !== null);
    this.element.classList.toggle('is-folded', this.isFolded);
    for (const node of [this.head, this.list, this.find.element]) {
      node.hidden = this.isFolded;
    }
    for (const node of [this.unfold, this.upright]) {
      node.hidden = !this.isFolded;
    }
    const { t } = this.api.i18n;
    const { markedRow: row, functions } = this.session;
    this.upright.textContent = row === null ? t('architecture.side.title') : t('architecture.side.folded', { name: row.name });
    this.list.replaceChildren(...(functions === null ? [] : this.rows(functions)));
  }

  /** Opens the side where it is folded, and puts the caret into the search. */
  startSearch(): void {
    if (this.isFolded) {
      this.fold(false);
    }
    this.find.focus();
  }

  private fold(isFolded: boolean): void {
    this.folded = isFolded;
    this.onFold();
    (isFolded ? this.unfold : this.head.querySelector('button'))?.focus();
  }

  private rows(functions: Functions): readonly HTMLElement[] {
    const { t } = this.api.i18n;
    const { groups } = functions;
    const isMany = groups.length > 1;
    const listed = groups.flatMap((group) => [...(isMany ? [el('div', 'architecture-group', group.name)] : []), ...group.rows.map((row) => this.rowOf(row))]);
    const hint = (text: string): HTMLElement => el('p', 'architecture-side-hint', text);
    if (listed.length > 0) {
      return [...listed, ...this.remarksOf(functions, groups), hint(t('architecture.side.rest')), ...this.gaps()];
    }
    const pages = functions.pages.slice(0, MOST_PAGES).map((page) => this.pageRow(page));
    const missing = pages.length === 0 ? [hint(t('architecture.side.no_pages'))] : [...pages, hint(t('architecture.side.no_pictures'))];
    return [...missing, ...this.remarksOf(functions, groups), hint(t('architecture.side.any')), ...this.gaps()];
  }

  /** A page of the architecture, opened as a document. */
  private pageRow({ path, title }: Functions['pages'][number]): HTMLElement {
    const node = button('architecture-function', () => this.pages.open(path), named('span', '', title));
    setClosed(node, path, this.pages.closed(path));
    node.dataset['architectureKey'] = `page|${path}`;
    return node;
  }

  private rowOf(row: FunctionRow): HTMLElement {
    const { t } = this.api.i18n;
    const isOn = this.session.markedRow === row;
    const trouble = row.wrong.length > 0 ? t('architecture.side.no_picture') : row.open > 0 ? t('architecture.way_list.open_some', { n: row.open }) : null;
    const node = button(
      'architecture-function',
      () => this.onChoose(row.id),
      el('span', '', row.name),
      isOn && row.sentence !== '' ? el('span', 'architecture-sentence', row.sentence) : null,
      trouble === null ? null : el('span', 'architecture-trouble', this.api.ui.icon('circle-alert', 14), trouble),
    );
    node.dataset['architectureKey'] = `function|${row.id}`;
    node.setAttribute('aria-pressed', String(isOn));
    return node;
  }

  /** What stands in the files of the pictures and fits nothing: said here, as no picture can say it. */
  private remarksOf({ wrong }: Functions, groups: readonly FunctionGroup[]): readonly HTMLElement[] {
    const all = [...wrong, ...groups.flatMap((group) => group.wrong.map((one) => `${group.file}: ${one}`))];
    return this.listOf('remarks', all, el('span', 'architecture-trouble', this.api.ui.icon('circle-alert', 14), this.api.i18n.t('architecture.side.remarks', { n: all.length })));
  }

  /** What was not read in full, wherever it lies: who uses whom may be missing there. */
  private gaps(): readonly HTMLElement[] {
    const all = this.session.state?.read?.gaps ?? [];
    return this.listOf('gaps', all, el('span', 'architecture-quiet', this.api.i18n.t('architecture.bar.gaps', { n: all.length })));
  }

  /** A line that opens a list; none where there is nothing to list. */
  private listOf(key: Listed, all: readonly string[], text: HTMLElement): readonly HTMLElement[] {
    if (all.length === 0) {
      return [];
    }
    const isOpen = this.open.has(key);
    text.append(this.api.ui.icon(isOpen ? 'chevron-down' : 'chevron-right', 14));
    const toggle = button('architecture-function', () => {
      this.open[isOpen ? 'delete' : 'add'](key);
      this.onFold();
    }, text);
    toggle.dataset['architectureKey'] = key;
    toggle.setAttribute('aria-expanded', String(isOpen));
    return [toggle, ...(isOpen ? [el('ul', 'architecture-remarks', ...all.map((one) => el('li', '', one)))] : [])];
  }
}
