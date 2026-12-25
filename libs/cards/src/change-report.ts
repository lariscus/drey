// i18n: catalog
/**
 * The report of a planned architecture change, plain DOM: why, what comes, changes and goes, who is affected, which
 * decisions it touches, and the changed pages as they will read. The owner confirms it here or sends it back. Plugins
 * reach it as `api.ui.createChangeReport`. What it says and in which order is the model's
 * (`shared/cards/change-report-model.ts`); its look is `change-report.css` and `change-report-page.css`.
 *
 * All its words come from a model and are drawn as text only.
 */
import { changesOn } from '../../../shared/architecture-change';
import type { ChangedPageView, ChangeReportCallbacks, ChangeReportView } from '../../../shared/cards';
import { changeReportOf, isLoud, type ChangeReport, type ReportState } from '../../../shared/cards/change-report-model';
import type { DocumentText } from '../../../shared/comment-documents';
import type { MessageKey } from '../../../shared/i18n';
import type { ChangedPageHandle, ChangeReportHandle } from '../../../shared/plugin-api/renderer';
import { ChangeReportActions } from './change-report-actions';
import { partKey, putButton, type CommentedPart } from './change-report-comments';
import { button, el, findingsList, focusIn, sign, words, type ChangeReportDeps } from './change-report-dom';
import { ChangeReportPage } from './change-report-page';
import { drawParts, PARTS } from './change-report-rows';
import { drawnText } from './drawn-text';

export type { ChangeReportDeps } from './change-report-dom';
export type { CommentedPart, CommentPort } from './change-report-comments';

const STATES = {
  refused: { icon: 'triangle-alert', key: 'cards.change.state.refused' },
  contradicts: { icon: 'triangle-alert', key: 'cards.change.state.contradicts' },
  not_found: { icon: 'triangle-alert', key: 'cards.change.state.not_found' },
  unread: { icon: 'help-circle', key: 'cards.change.state.unread' },
  partly: { icon: 'help-circle', key: 'cards.change.state.partly' },
  agrees: { icon: 'check', key: 'cards.change.state.agrees' },
} as const satisfies Record<ReportState['kind'], { icon: string; key: MessageKey }>;

let nextId = 0;

class ChangeReportCard implements ChangeReportHandle {
  readonly element = el('div', 'cr');
  private readonly id = `cr-${(nextId += 1)}`;
  private readonly top = el('div', '');
  private readonly pagesElement = el('div', 'cr-pages');
  private readonly actions: ChangeReportActions;
  private pages: readonly ChangeReportPage[] = [];
  private shown = '';
  private key: string | null = null;

  constructor(
    view: ChangeReportView,
    private readonly deps: ChangeReportDeps,
    private readonly callbacks: ChangeReportCallbacks,
  ) {
    this.element.setAttribute('role', 'group');
    this.element.setAttribute('aria-labelledby', this.id);
    this.actions = new ChangeReportActions(deps, callbacks);
    this.element.append(this.top, this.pagesElement);
    this.update(view);
  }

  update(view: ChangeReportView): void {
    const { onConfirm, onSendBack, onShowPicture, onShowPlace } = this.callbacks;
    const report = changeReportOf(view, onShowPlace !== undefined);
    // What the owner reads is drawn again only when it says something else: his place on a page stays.
    const now = JSON.stringify([view.change, view.notAffected, view.inPicture, view.alsoServes, view.otherUsers]);
    if (now !== this.shown || view.key !== this.key) {
      const refocus = view.key === this.key ? focusIn(this.top) : null;
      this.drawPages(report, view.key === this.key);
      this.drawTop(report);
      refocus?.(this.top);
      this.deps.comments?.drawn(this.commented());
      this.shown = now;
      this.key = view.key;
    }
    const isAsking = !report.fits && [onConfirm, onSendBack, onShowPicture].some((one) => one !== undefined);
    // What stays is not put in again: that would take the focus from it.
    if (!isAsking) {
      this.actions.element.remove();
    } else if (this.actions.element.parentElement === null) {
      this.element.append(this.actions.element);
    }
    this.actions.draw(view, report);
  }

  texts(): readonly DocumentText[] {
    const rows = this.rows().map(({ part, heading, body }) => ({ part, heading, text: drawnText(body).text }));
    return [...rows, ...this.pages.map((page) => ({ part: page.commented().part, heading: page.commented().heading, text: page.words() }))];
  }

  private commented(): readonly CommentedPart[] {
    // The state of a page is asked for when it matters: he opens and closes it.
    const pages = this.pages.map((page): CommentedPart => {
      const { part, heading, body } = page.commented();
      return { part, heading, body, get head() { return page.commented().head; }, get isOpen() { return page.isOpen; } };
    });
    return [...this.rows(), ...pages];
  }

  private rows(): readonly CommentedPart[] {
    const { t, comments } = this.deps;
    return [...this.top.querySelectorAll<HTMLElement>('[data-part]')].flatMap((row) => {
      const id = row.dataset['part'] as keyof typeof PARTS;
      const body = row.querySelector<HTMLElement>('dd') ?? row;
      return [{ part: partKey(comments, id), heading: t(PARTS[id]), head: row.querySelector<HTMLElement>('dt') ?? row, body, isOpen: true }];
    });
  }

  focus(): void {
    this.element.querySelector<HTMLElement>('button')?.focus();
  }

  dispose(): void {
    this.element.remove();
  }

  private drawTop(report: ChangeReport): void {
    const { t, icon } = this.deps;
    this.element.classList.toggle('is-fits', report.fits);
    if (report.fits) {
      const title = el('strong', '', t('cards.change.fits'));
      title.id = this.id;
      const why = el('div', '', title, ' ', words(report.why));
      const row = el('div', 'cr-fits', sign(icon('pencil', 16), 'cr-by', t('cards.change.by.plan')), why);
      if (this.deps.comments !== undefined) {
        row.dataset['part'] = 'why';
        putButton(this.deps, row, { part: partKey(this.deps.comments, 'why'), heading: t(PARTS.why), passage: why });
      }
      this.top.replaceChildren(row, ...findingsList(this.deps, report.findings));
      return;
    }
    const title = el('h2', 'cr-title', report.title === '' ? t('cards.change.title') : words(report.title));
    title.id = this.id;
    const unread = report.unread === null ? [] : [el('p', 'cr-quiet cr-unread', t('cards.change.unread_because', { reason: words(report.unread) }))];
    const { onShowPlace, onShowLine } = this.callbacks;
    const isBeside = onShowPlace !== undefined;
    this.element.classList.toggle('is-beside', isBeside);
    const goTo = (names: readonly string[]): (() => void) | null => {
      if (onShowPlace !== undefined) {
        return () => onShowPlace(names);
      }
      for (const page of this.pages) {
        const at = page.placeOf(names);
        if (at !== null) {
          return () => page.goTo(at);
        }
      }
      return null;
    };
    const lineOf = onShowLine === undefined ? undefined : (line: number): HTMLElement => button('cr-link', () => onShowLine(line), t('cards.change.line', { line }));
    this.top.replaceChildren(el('div', 'cr-head', title, this.stateOf(report, isBeside)), ...unread, ...findingsList(this.deps, report.findings.filter((one) => !isBeside || isLoud(one)), lineOf), drawParts({ ...this.deps, goTo, beside: isBeside ? this.callbacks : null }, report.parts), ...(isBeside ? findingsList(this.deps, report.findings.filter((one) => !isLoud(one)), lineOf) : []));
  }

  /** Above a picture what does not fit is counted as one, and what was not read in full is said where it counts: at who is affected. */
  private stateOf({ state, findings }: ChangeReport, isBeside: boolean): HTMLElement {
    const { t, icon } = this.deps;
    const n = isBeside && state.kind !== 'refused' ? findings.filter(isLoud).length : 0;
    if (n > 0) {
      return el('span', 'cr-state is-wrong', icon('circle-alert', 16), el('span', '', t('cards.change.state.wrong', { n })));
    }
    const kind = isBeside && state.isOnlyLeftOut === true ? 'agrees' : state.kind;
    const { icon: name, key } = state.isNames === true ? { icon: 'circle-alert', key: 'cards.change.state.names' as const } : STATES[kind];
    const node = el('span', `cr-state is-${kind}`, icon(name, 16), el('span', '', t(key, { n: state.n })));
    node.title = t('cards.change.state.hint');
    return node;
  }

  private drawPages(report: ChangeReport, isSame: boolean): void {
    if (this.callbacks.onShowPlace !== undefined) {
      this.pagesElement.remove();
      return;
    }
    const { t } = this.deps;
    const before = (isSame ? this.pages : []).map((page) => ({ page, refocus: focusIn(page.element) }));
    this.pages = report.pages.map((page) => new ChangeReportPage(this.deps, page));
    const head = el('h3', 'cr-pages-title', t('cards.change.pages'));
    const none = report.state.kind === 'refused' ? [] : [head, el('p', 'cr-quiet', t('cards.change.no_pages'))];
    this.pagesElement.replaceChildren(...(report.fits ? [] : this.pages.length === 0 ? none : [head, ...this.pages.map(({ element }) => element)]));
    for (const page of this.pages) {
      const old = before.find((one) => one.page.page.path === page.page.path);
      if (old !== undefined) {
        page.like(old.page);
        old.refocus?.(page.element);
      }
    }
  }
}

/** One page without the report around it. */
export function createChangedPage({ page, isPlanned, isFinal = false }: ChangedPageView, deps: ChangeReportDeps): ChangedPageHandle {
  const places = changesOn(page).length;
  const drawn = new ChangeReportPage(deps, { path: page.path, title: page.title, fate: 'changed', page, places, findings: [] }, isPlanned ? 'alone' : 'plain');
  drawn.like({ isOpen: true, isFinal });
  const element = el('div', 'cr', drawn.element);
  deps.comments?.drawn([drawn.commented()]);
  return {
    element,
    get isFinal() {
      return drawn.isFinal;
    },
    goTo: (names) => {
      const at = names.length === 0 ? (changesOn(page)[0] ?? null) : drawn.placeOf(names);
      if (at !== null) {
        drawn.goTo(at);
      }
      return at !== null;
    },
    takeTools: () => el('div', 'cr is-apart', drawn.takeTools()),
    dispose: () => element.remove(),
  };
}

/** `callbacks` with no action at all make a card that is only read. */
export function createChangeReport(view: ChangeReportView, deps: ChangeReportDeps, callbacks: ChangeReportCallbacks = {}): ChangeReportHandle {
  return new ChangeReportCard(view, deps, callbacks);
}
