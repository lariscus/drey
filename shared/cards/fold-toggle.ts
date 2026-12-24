/**
 * The one fold of a clamped text (owner request 2026-12-14, "fold only what is worth folding"; it replaces req-967's
 * Show more / Show less button). A text is clamped only when `MIN_HIDDEN_LINES` or more lines would stay hidden; below
 * that it stands whole with no control (`root` then carries `is-whole`, which the stylesheet reads as "no clamp"). Closed, the text fades out towards its last visible line (CSS, on `foldedClass`)
 * and one quiet full-width row stands below it: a chevron and the count of hidden lines. A click on the faded text
 * opens it as well. Open, nothing stands below the text: the way back is an icon-only chevron-up -- at the right end of
 * the section's heading row when the host hands one over (`heading`, kept in view by the stylesheet), else in the corner
 * of the open block (`corner`) or, for a card without a heading, a quiet row below (`below`). The height animates
 * (measured, then released to `none` so a later reflow still fits) unless the owner asked for reduced motion.
 * Plain DOM, shared by the desk's folds, the Handover and the question card (Mission Control embeds it); each surface
 * only styles its classes.
 */

/** A text hiding fewer lines than this stands whole. */
export const MIN_HIDDEN_LINES = 5;
/** How long opening and folding take; local to the fold, no global motion token reaches this long. */
export const FOLD_MS = 300;

export type FoldBackPlace =
  /** The icon-only button joins this heading row (see `wrapFoldHeading`). */
  | { readonly kind: 'heading'; readonly heading: HTMLElement }
  /** The icon-only button sticks to the top right corner of the open block (the heading is outside the widget). */
  | { readonly kind: 'corner' }
  /** A quiet row below the open text, for a card with no heading row. */
  | { readonly kind: 'below' };

export interface FoldToggleOptions {
  /** The clamped text block the controls refer to (`aria-controls`) and whose height animates. */
  readonly body: HTMLElement;
  /** Where the closed-state row is appended (after the text). */
  readonly host: HTMLElement;
  /** The element that carries `openClass` and `foldedClass`. */
  readonly root: HTMLElement;
  /** The closed-state row's class; the fold-back button gets `${className}-back`. */
  readonly className: string;
  readonly openClass: string;
  /** Set on `root` while the text is cut and closed: the fade and the pointer cursor hang on it. */
  readonly foldedClass: string;
  readonly foldBack: FoldBackPlace;
  /** The host's icon (`chevron-down` / `chevron-up`, 16 px); absent = a text glyph. This file draws no SVG of its own. */
  readonly icon?: (name: 'chevron-down' | 'chevron-up') => Element;
  /** The row's text from the hidden line count (`8 more lines`). */
  readonly moreLabel: (hidden: number) => string;
  /** The row's tooltip (`Show all of Description`). */
  readonly moreHint: string;
  /** The fold-back button's `title` and `aria-label` (`Fold Description`). */
  readonly foldLabel: string;
  readonly expanded: boolean;
  /** How many lines the closed text hides; measured only while closed. */
  readonly hiddenLines: () => number;
  readonly onToggle?: (expanded: boolean) => void;
}

export interface FoldToggle {
  /** The closed-state row. */
  readonly button: HTMLButtonElement;
  /** The icon-only fold-back button. */
  readonly foldBack: HTMLButtonElement;
  /** Re-reads the hidden lines (while closed) and repaints. */
  measure(): void;
  isExpanded(): boolean;
}

/** On `root` while the text hides too little to fold: it stands whole, with no control. */
export const WHOLE_CLASS = 'is-whole';

let nextId = 0;

/** How many lines of `block` stay hidden by a clamp of `clampLines`, from its measured heights; 0 when it fits. */
export function hiddenLinesOf(block: HTMLElement, clampLines: number): number {
  if (clampLines <= 0 || block.clientHeight <= 0 || block.scrollHeight <= block.clientHeight + 1) {
    return 0;
  }
  const line = block.clientHeight / clampLines;
  return Math.max(0, Math.round(block.scrollHeight / line) - clampLines);
}

/** Whether a clamp hiding `hidden` lines is worth a control. */
export function isWorthFolding(hidden: number): boolean {
  return hidden >= MIN_HIDDEN_LINES;
}

/** A heading row for a fold: the heading element and, at its right end, the room the fold-back button joins. */
export function wrapFoldHeading(title: HTMLElement, className: string): HTMLElement {
  const row = document.createElement('div');
  row.className = className;
  row.append(title);
  return row;
}

/** The host's chevron, or a text glyph where the host has no icons (Mission Control). */
function chevron(up: boolean, icon: FoldToggleOptions['icon']): Element {
  const name = up ? 'chevron-up' : 'chevron-down';
  if (icon !== undefined) {
    return icon(name);
  }
  const glyph = document.createElement('span');
  glyph.dataset['glyph'] = up ? '\u25B4' : '\u25BE';
  glyph.setAttribute('aria-hidden', 'true');
  return glyph;
}

function prefersReducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Animates `body`'s height from where it stands to what `change` makes of it, then releases the inline styles. */
function animateHeight(body: HTMLElement, change: () => void): void {
  const from = body.offsetHeight;
  body.style.height = '';
  change();
  const to = body.offsetHeight;
  if (prefersReducedMotion() || from === to || from === 0) {
    return;
  }
  body.style.overflow = 'hidden';
  body.style.height = `${from}px`;
  void body.offsetHeight;
  body.style.transition = `height ${FOLD_MS}ms var(--ease-out, ease-out)`;
  body.style.height = `${to}px`;
  let done = false;
  const finish = (): void => {
    if (done) {
      return;
    }
    done = true;
    body.removeEventListener('transitionend', onEnd);
    body.style.height = '';
    body.style.overflow = '';
    body.style.transition = '';
  };
  const onEnd = (event: Event): void => {
    if (event.target === body) {
      finish();
    }
  };
  body.addEventListener('transitionend', onEnd);
  setTimeout(finish, FOLD_MS + 60);
}

export function createFoldToggle(options: FoldToggleOptions): FoldToggle {
  const { body, root, openClass, foldedClass } = options;
  if (body.id === '') {
    nextId += 1;
    body.id = `fold-text-${nextId}`;
  }
  const button = document.createElement('button');
  button.type = 'button';
  button.className = options.className;
  button.setAttribute('aria-controls', body.id);
  button.title = options.moreHint;
  button.hidden = true;
  const rowText = document.createElement('span');
  button.append(chevron(false, options.icon), rowText);
  options.host.append(button);

  const foldBack = document.createElement('button');
  foldBack.type = 'button';
  foldBack.className = `${options.className}-back`;
  foldBack.dataset['place'] = options.foldBack.kind;
  foldBack.title = options.foldLabel;
  foldBack.setAttribute('aria-label', options.foldLabel);
  foldBack.setAttribute('aria-controls', body.id);
  foldBack.hidden = true;
  foldBack.append(chevron(true, options.icon));
  if (options.foldBack.kind === 'heading') {
    options.foldBack.heading.classList.add('has-fold-back');
    options.foldBack.heading.append(foldBack);
  } else if (options.foldBack.kind === 'corner') {
    root.insertBefore(foldBack, root.firstChild);
  } else {
    options.host.append(foldBack);
  }

  let expanded = options.expanded;
  // Opened from a rebuild: it was cut while closed, or it could not have been opened.
  let hidden = expanded ? MIN_HIDDEN_LINES : 0;
  // Until the first read the text stays clamped, so nothing flashes whole and then folds.
  let measured = false;
  const paint = (): void => {
    const folded = isWorthFolding(hidden);
    root.classList.toggle(openClass, expanded);
    root.classList.toggle(foldedClass, folded && !expanded);
    root.classList.toggle(WHOLE_CLASS, measured && !folded && !expanded);
    rowText.textContent = options.moreLabel(hidden);
    button.setAttribute('aria-expanded', String(expanded));
    button.hidden = !folded || expanded;
    foldBack.setAttribute('aria-expanded', String(expanded));
    foldBack.hidden = !folded || !expanded;
  };
  const measure = (): void => {
    if (!expanded) {
      // Measured clamped: the whole-text class is lifted for the read and put back by paint.
      root.classList.remove(WHOLE_CLASS);
      hidden = options.hiddenLines();
      measured = true;
    }
    paint();
  };
  const toggle = (next: boolean): void => {
    if (expanded === next) {
      return;
    }
    animateHeight(body, () => {
      expanded = next;
      options.onToggle?.(expanded);
      measure();
    });
    if (!expanded && typeof body.scrollIntoView === 'function') {
      body.scrollIntoView({ block: 'nearest' });
    }
  };
  button.addEventListener('click', () => toggle(true));
  foldBack.addEventListener('click', () => toggle(false));
  body.addEventListener('click', (event) => {
    const target = event.target;
    const onControl = target instanceof Element && target.closest('a, button, input, textarea') !== null;
    const selecting = typeof getSelection === 'function' && (getSelection()?.toString() ?? '') !== '';
    if (!expanded && isWorthFolding(hidden) && !onControl && !selecting) {
      toggle(true);
    }
  });
  paint();
  return { button, foldBack, measure, isExpanded: () => expanded };
}
