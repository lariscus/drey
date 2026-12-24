/**
 * The extended-Markdown inline widgets (conceal layer): the emoji glyph
 * for a `:shortcode:`, the superscript number for a `[^footnote]`
 * reference, and the icon/label title bar replacing a callout's
 * `[!TYPE]` marker. Small, stateless DOM — the interactive block widgets
 * (math) live in `math-widget.ts`.
 */
import { WidgetType } from '@codemirror/view';
import {
  CALLOUT_ICONS,
  type CalloutFamily,
  type CalloutIconShape,
} from '../../../../shared/markdown/callouts';

/** `:joy:` → the actual emoji character. */
export class EmojiWidget extends WidgetType {
  constructor(readonly glyph: string) {
    super();
  }

  override eq(other: EmojiWidget): boolean {
    return other.glyph === this.glyph;
  }

  toDOM(): HTMLElement {
    const span = document.createElement('span');
    span.className = 'lp-emoji';
    span.textContent = this.glyph;
    return span;
  }
}

/** `[^label]` → its superscript number. */
export class FootnoteRefWidget extends WidgetType {
  constructor(readonly number: number) {
    super();
  }

  override eq(other: FootnoteRefWidget): boolean {
    return other.number === this.number;
  }

  toDOM(): HTMLElement {
    const sup = document.createElement('sup');
    sup.className = 'lp-footnote-ref';
    sup.textContent = String(this.number);
    return sup;
  }
}

/** `[^label]:` at a definition's start → `n.` */
export class FootnoteDefMarkWidget extends WidgetType {
  constructor(readonly number: number) {
    super();
  }

  override eq(other: FootnoteDefMarkWidget): boolean {
    return other.number === this.number;
  }

  toDOM(): HTMLElement {
    const span = document.createElement('span');
    span.className = 'lp-footnote-ref';
    span.textContent = `${this.number}.`;
    return span;
  }
}

const SVG_NS = 'http://www.w3.org/2000/svg';

/** A 24x24 stroke icon from Lucide path data, coloured by `currentColor`. */
function strokeIcon(shapes: readonly CalloutIconShape[], className: string): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', className);
  svg.setAttribute('aria-hidden', 'true');
  for (const shape of shapes) {
    const el = document.createElementNS(SVG_NS, shape.kind);
    if (shape.kind === 'path') {
      el.setAttribute('d', shape.d);
    } else {
      el.setAttribute('cx', String(shape.cx));
      el.setAttribute('cy', String(shape.cy));
      el.setAttribute('r', String(shape.r));
    }
    svg.appendChild(el);
  }
  return svg;
}

const CHEVRON_RIGHT: readonly CalloutIconShape[] = [{ kind: 'path', d: 'm9 18 6-6-6-6' }];
const CHEVRON_DOWN: readonly CalloutIconShape[] = [{ kind: 'path', d: 'm6 9 6 6 6-6' }];

/**
 * `[!TYPE]` → the callout's line icon and (when the marker line carries
 * no custom title) its label; a custom title renders as the plain text
 * that already follows the marker. A foldable callout (`[!TYPE]-` /
 * `[!TYPE]+`, req-54) folds on a click on the widget
 * (`livePreviewConceal`'s mousedown handler); its chevron is a
 * `CalloutChevronWidget` at the end of the title line.
 */
export class CalloutTitleWidget extends WidgetType {
  constructor(
    readonly family: CalloutFamily,
    readonly label: string | null,
    readonly fold: 'open' | 'closed' | null = null,
  ) {
    super();
  }

  override eq(other: CalloutTitleWidget): boolean {
    return other.family === this.family && other.label === this.label && other.fold === this.fold;
  }

  toDOM(): HTMLElement {
    const span = document.createElement('span');
    span.className = 'lp-callout-title';
    if (this.fold !== null) {
      span.classList.add('lp-callout-foldable');
      span.dataset['fold'] = this.fold;
    }
    span.appendChild(strokeIcon(CALLOUT_ICONS[this.family], 'lp-callout-icon'));
    if (this.label !== null) {
      const label = document.createElement('span');
      label.className = 'lp-callout-label';
      label.textContent = this.label;
      span.appendChild(label);
    }
    return span;
  }
}

/** The fold chevron after a foldable callout's title: right while folded, down while open. */
export class CalloutChevronWidget extends WidgetType {
  constructor(readonly fold: 'open' | 'closed') {
    super();
  }

  override eq(other: CalloutChevronWidget): boolean {
    return other.fold === this.fold;
  }

  toDOM(): HTMLElement {
    const span = document.createElement('span');
    span.className = 'lp-callout-chevron lp-callout-foldable';
    span.dataset['fold'] = this.fold;
    span.title = this.fold === 'closed' ? 'Expand' : 'Collapse';
    span.setAttribute('aria-label', span.title);
    span.appendChild(strokeIcon(this.fold === 'closed' ? CHEVRON_RIGHT : CHEVRON_DOWN, 'lp-callout-chevron-icon'));
    return span;
  }
}
