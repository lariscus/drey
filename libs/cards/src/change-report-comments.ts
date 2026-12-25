// i18n: catalog
/** Comments on the report of a planned change: a button at every part and every changed passage, and what the host needs to place the cards. */
import type { ChangedPage } from '../../../shared/architecture-change';
import { changesOn } from '../../../shared/architecture-change';
import { button, type ChangeReportDeps } from './change-report-dom';

/** A stretch of the card that takes comments. */
export interface CommentedPart {
  readonly part: string;
  readonly heading: string;
  /** Its heading: where a comment stands whose passage is gone or not on screen. */
  readonly head: HTMLElement;
  /** Its words (`drawnText`). */
  readonly body: HTMLElement;
  /** Whether its words are drawn: those of a closed page are not. */
  readonly isOpen: boolean;
}

/** The host's side: it places the cards and marks the passages. */
export interface CommentPort {
  /** What the keys of the card's parts begin with. */
  readonly part: string;
  /** The card was drawn anew: these are its parts from now on. */
  drawn(parts: readonly CommentedPart[]): void;
  /** A page was opened or closed. */
  moved(): void;
  /** The button at `passage` was pressed: a comment on what is selected in it, else on all of it. */
  start(part: string, passage: HTMLElement): void;
}

export const partKey = (port: CommentPort | undefined, id: string): string => (port === undefined || port.part === '' ? id : `${port.part}/${id}`);

/** The button at the right end of `row`'s first line. */
export function putButton({ t, icon, comments }: ChangeReportDeps, row: HTMLElement, at: { readonly part: string; readonly heading: string; readonly passage: HTMLElement }): void {
  if (comments === undefined) {
    return;
  }
  const node = button('cr-comment', () => comments.start(at.part, at.passage), icon('message-square', 16));
  // The words selected stay selected: they are what the comment is on.
  node.addEventListener('mousedown', (event) => event.preventDefault());
  const name = t('cards.change.comment', { part: at.heading });
  node.title = name;
  node.setAttribute('aria-label', name);
  row.classList.add('cr-commentable');
  row.append(node);
}

/** A button at every changed passage of a drawn page. */
export function putPageButtons(deps: ChangeReportDeps, page: ChangedPage, byBlock: readonly HTMLElement[], at: { readonly part: string; readonly heading: string }): void {
  for (const passage of new Set(changesOn(page).flatMap((n) => byBlock[n] ?? []))) {
    const cell = passage instanceof HTMLTableRowElement ? passage.cells[passage.cells.length - 1] : undefined;
    putButton(deps, cell ?? passage, { ...at, passage });
  }
}
