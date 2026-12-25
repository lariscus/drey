// i18n: catalog
/** One changed page of the report: it opens below its line, with its changes marked or as it reads afterwards. */
import { changesOn, placeOnPage } from '../../../shared/architecture-change';
import type { ReportPage } from '../../../shared/cards/change-report-model';
import { drawBlocks, type DrawnPage } from './change-report-blocks';
import { partKey, putPageButtons, type CommentedPart } from './change-report-comments';
import { button, el, findingsList, words, type ChangeReportDeps } from './change-report-dom';
import { drawnText } from './drawn-text';

const FATES = { changed: null, new: 'cards.change.page.is_new', gone: 'cards.change.page.is_gone' } as const;

let nextId = 0;

/** The nearest element around `node` that scrolls; else the page. */
function scrollerOf(node: HTMLElement): Element | null {
  for (let at = node.parentElement; at !== null; at = at.parentElement) {
    if (at.scrollHeight > at.clientHeight && /auto|scroll/.test(getComputedStyle(at).overflowY)) {
      return at;
    }
  }
  return document.scrollingElement;
}

export class ChangeReportPage {
  readonly element = el('section', 'cr-page');
  private readonly body = el('div', 'cr-page-body');
  private readonly text = el('article', 'cr-text');
  private readonly head = el('div', 'cr-page-head');
  private readonly fold: HTMLButtonElement;
  private readonly tools = el('div', 'cr-page-tools');
  private drawn: DrawnPage | null = null;
  isFinal = false;
  /** The place that was asked for last. */
  private at: number | null = null;

  constructor(
    private readonly deps: ChangeReportDeps,
    readonly page: ReportPage,
    /** `listed`: a line of the report that opens. `alone`: open, without a name of its own. `plain`: also without a change to show. */
    private readonly look: 'listed' | 'alone' | 'plain' = 'listed',
  ) {
    const { t, icon } = deps;
    this.body.id = `cr-page-${(nextId += 1)}`;
    this.body.hidden = true;
    this.fold = button('cr-fold', () => this.open(!this.isOpen), icon('chevron-right', 16), el('span', 'cr-page-title', words(page.title)));
    this.fold.setAttribute('aria-controls', this.body.id);
    this.fold.setAttribute('aria-expanded', 'false');
    this.fold.title = words(page.path);
    const fate = FATES[page.fate];
    const about = page.page === null ? t('cards.change.not_checked') : fate !== null ? t(fate) : page.page.unseen ? '' : t('cards.change.page.places', { n: page.places });
    this.head.append(this.fold, el('span', 'cr-quiet', about), this.tools);
    this.body.append(...this.notes(), this.text);
    this.element.append(this.head, ...findingsList(deps, page.findings), this.body);
    if (look === 'listed') {
      this.drawTools();
      return;
    }
    this.element.classList.add('is-alone');
    this.head.replaceChildren(this.tools);
    this.head.hidden = look === 'plain';
    this.open(true);
  }

  get isOpen(): boolean {
    return !this.body.hidden;
  }

  open(isOpen: boolean): void {
    this.body.hidden = !isOpen;
    this.fold.setAttribute('aria-expanded', String(isOpen));
    this.element.classList.toggle('is-open', isOpen);
    if (isOpen && this.drawn === null && this.page.page !== null) {
      this.drawn = drawBlocks(this.deps, this.page.page);
      this.text.append(...this.drawn.nodes);
      putPageButtons(this.deps, this.page.page, this.drawn.byBlock, this.commented());
    }
    this.drawTools();
    this.deps.comments?.moved();
    if (!isOpen) {
      // The line it closes into may have stayed on screen only because the page was long.
      this.element.scrollIntoView?.({ block: 'nearest' });
    }
  }

  /** The page as something to comment on. */
  commented(): CommentedPart {
    const { deps, page, text, element, isOpen } = this;
    const part = this.look === 'listed' ? partKey(deps.comments, `page:${page.path}`) : (deps.comments?.part ?? '');
    return { part, heading: words(page.title), head: isOpen && this.look !== 'listed' ? element : this.head, body: text, isOpen };
  }

  /** Its words, also while it is closed; a drawing has none. */
  words(): string {
    if (this.drawn !== null || this.page.page === null) {
      return drawnText(this.text).text;
    }
    const { t, icon } = this.deps;
    return drawnText(el('div', '', ...drawBlocks({ t, icon }, this.page.page).nodes)).text;
  }

  /** Where the page speaks of the first of these names; null when it does not. */
  placeOf(names: readonly string[]): number | null {
    return this.page.page === null ? null : placeOnPage(this.page.page, names);
  }

  /** Opens the page at this place and marks it. */
  goTo(at: number): void {
    this.open(true);
    this.drawn?.byBlock.forEach((node) => node.classList.remove('is-target'));
    this.at = at;
    const node = this.drawn?.byBlock[at];
    node?.classList.add('is-target');
    node?.scrollIntoView?.({ block: 'center' });
  }

  /** Takes over what the reader had opened when the same report is drawn again. */
  like({ isOpen, isFinal }: Pick<ChangeReportPage, 'isOpen' | 'isFinal'>): void {
    this.isFinal = isFinal;
    this.text.classList.toggle('is-final', isFinal);
    if (isOpen) {
      this.open(true);
    }
  }

  /** The tools stand somewhere else from now on. */
  takeTools(): HTMLElement {
    this.head.hidden = true;
    return this.tools;
  }

  private notes(): readonly HTMLElement[] {
    const { t } = this.deps;
    const { page, fate } = this.page;
    const note = page === null ? t('cards.change.page.not_compared') : page.unseen ? t('cards.change.page.unseen') : null;
    const goes = fate === 'gone' ? [el('p', 'cr-quiet cr-only-final', t('cards.change.page.is_gone'))] : [];
    if (goes.length > 0) {
      this.text.append(...goes);
    }
    return note === null ? [] : [el('p', 'cr-quiet', note)];
  }

  private drawTools(): void {
    if (!this.isOpen || this.page.page === null) {
      this.tools.replaceChildren();
      return;
    }
    const { t, icon } = this.deps;
    const step = (by: 1 | -1, name: string): HTMLElement => {
      const node = button('cr-icon', () => this.step(by), icon(by === 1 ? 'chevron-down' : 'chevron-up', 16));
      const off = this.page.places === 0;
      node.title = off ? t('cards.change.page.no_places') : name;
      node.setAttribute('aria-label', name);
      node.setAttribute('aria-disabled', String(off));
      return node;
    };
    const isAsItWas = this.look === 'alone' && this.page.places === 0 && this.page.page.unseen === false;
    const part = (final: boolean, name: string): HTMLButtonElement => {
      const node = button('cr-seg-part', () => (isAsItWas ? undefined : this.show(final)), name);
      node.setAttribute('aria-disabled', String(isAsItWas));
      node.title = isAsItWas ? t('cards.change.page.no_places') : '';
      node.setAttribute('aria-pressed', String(final === this.isFinal));
      return node;
    };
    const look = el('div', 'cr-seg', part(false, t('cards.change.page.changes')), part(true, t('cards.change.page.final')));
    look.setAttribute('role', 'group');
    look.setAttribute('aria-label', t('cards.change.page.look'));
    this.tools.replaceChildren(step(-1, t('cards.change.page.step_back')), step(1, t('cards.change.page.step')), look);
  }

  /** Changes the look while the text under the reader's eyes stays where it is. */
  private show(isFinal: boolean): void {
    const top = this.tools.getBoundingClientRect().bottom;
    const held = this.drawn?.byBlock.find((node, at) => this.page.page?.blocks[at]?.fate === 'same' && node.getBoundingClientRect().bottom > top);
    const before = held?.getBoundingClientRect().top ?? 0;
    this.isFinal = isFinal;
    this.text.classList.toggle('is-final', isFinal);
    this.deps.comments?.moved();
    [...this.tools.querySelectorAll('.cr-seg-part')].forEach((node, at) => node.setAttribute('aria-pressed', String((at === 1) === isFinal)));
    const scroller = held === undefined ? null : scrollerOf(this.element);
    if (scroller !== null) {
      scroller.scrollTop += (held?.getBoundingClientRect().top ?? 0) - before;
    }
  }

  /** From change to change; at the end it begins again. */
  private step(by: 1 | -1): void {
    const { page } = this.page;
    // What went has no place in the final text.
    const places = page === null ? [] : changesOn(page).filter((at) => !this.isFinal || (page.blocks[at]?.fate !== 'gone' && page.blocks[at]?.asWritten !== true));
    const from = this.at ?? -1;
    const next = by === 1 ? (places.find((at) => at > from) ?? places[0]) : (places.filter((at) => at < from).at(-1) ?? places.at(-1));
    if (next !== undefined) {
      this.goTo(next);
    }
  }
}
