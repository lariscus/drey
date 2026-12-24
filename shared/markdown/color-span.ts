/**
 * Coloured text as Pandoc bracketed spans (req-432): `[text]{.red}`. The
 * dialect's one way to colour text, the form Pandoc, Quarto and
 * markdown-it-attrs read, so a file Drey writes stays readable elsewhere.
 *
 * A fixed palette of classes maps to theme tokens; a span whose classes name
 * no colour of the palette is still a span (its syntax hides) but renders
 * the text uncoloured. Pure: the Lezer grammar (`libs/markdown-surface`), the
 * markdown-it rule (`markdown-it-extended.ts`) and the transcript's renderer
 * all scan with `scanBracketedSpan`.
 */
import { spanStartsOf } from './inline-ahead';

/** The palette, in the order the manual names it. */
export const SPAN_COLORS = ['red', 'orange', 'yellow', 'green', 'blue', 'purple', 'muted'] as const;
export type SpanColor = (typeof SPAN_COLORS)[number];

/** The theme token each colour reads (`src/styles.css`, Mission Control's mirror). */
export const SPAN_COLOR_TOKENS: Readonly<Record<SpanColor, string>> = {
  red: 'var(--md-red)',
  orange: 'var(--md-orange)',
  yellow: 'var(--md-yellow)',
  green: 'var(--md-green)',
  blue: 'var(--md-blue)',
  purple: 'var(--md-purple)',
  muted: 'var(--text-4)',
};

/** The class a renderer puts on a coloured span (`md-color-red`). */
export const spanColorClass = (color: SpanColor): string => `md-color-${color}`;

/** One attribute: `.class`, `#id` or `key=value` / `key="value"`. */
const ATTR = String.raw`(?:[.#][A-Za-z_][\w-]*|[A-Za-z_][\w-]*=(?:"[^"\n]*"|[^\s"}]+))`;
const ATTRS = new RegExp(String.raw`^\{\s*${ATTR}(?:\s+${ATTR})*\s*\}`);

export interface BracketedSpan {
  /** Index of the closing `]`. */
  readonly close: number;
  /** Index just after the attributes' `}`. */
  readonly end: number;
  /** The first class of the palette among the attributes, or null. */
  readonly color: SpanColor | null;
}

/** The first palette colour among `{…}`'s classes. */
export function spanColorOf(attrs: string): SpanColor | null {
  for (const match of attrs.matchAll(/(?:^|[\s{])\.([A-Za-z_][\w-]*)/g)) {
    const name = match[1] as SpanColor;
    if ((SPAN_COLORS as readonly string[]).includes(name)) {
      return name;
    }
  }
  return null;
}

/**
 * The span that opens at `text[open]` (a `[`), or null. The content is
 * non-empty, stays on one line, may hold balanced brackets (a link inside)
 * and backslash escapes, and the `]` that closes it is followed at once by
 * an attribute block. Not a span: `[x](y)`, `[[wiki]]`, `[^1]`, `[ ]`.
 */
export function scanBracketedSpan(text: string, open: number): BracketedSpan | null {
  if (text[open] !== '[' || text[open + 1] === '^' || text[open + 1] === '[' || text[open + 1] === ']') {
    return null;
  }
  let depth = 0;
  for (let i = open + 1; i < text.length; i++) {
    const c = text[i];
    if (c === '\n') {
      return null;
    }
    if (c === '\\') {
      i++;
      continue;
    }
    if (c === '[') {
      depth++;
    } else if (c === ']') {
      if (depth > 0) {
        depth--;
        continue;
      }
      if (text.slice(open + 1, i).trim() === '') {
        return null;
      }
      const attrs = ATTRS.exec(text.slice(i + 1));
      return attrs === null ? null : { close: i, end: i + 1 + attrs[0].length, color: spanColorOf(attrs[0]) };
    }
  }
  return null;
}

/** A run of a line: plain text, or a span's inner text and its colour. */
export type SpanPart = { readonly kind: 'text'; readonly text: string } | { readonly kind: 'span'; readonly text: string; readonly color: SpanColor | null };

/** `a [b]{.red} c` as text, span, text — for renderers without a grammar (the transcript). */
export function splitBracketedSpans(text: string): SpanPart[] {
  const parts: SpanPart[] = [];
  const starts = spanStartsOf(text);
  let cursor = 0;
  for (let i = text.indexOf('['); i >= 0; i = text.indexOf('[', i + 1)) {
    // Only an escaped bracket is unknown to the starts.
    const span = starts.has(i) || text[i - 1] === '\\' ? scanBracketedSpan(text, i) : null;
    if (span === null) {
      continue;
    }
    if (i > cursor) {
      parts.push({ kind: 'text', text: text.slice(cursor, i) });
    }
    parts.push({ kind: 'span', text: text.slice(i + 1, span.close), color: span.color });
    cursor = span.end;
    i = span.end - 1;
  }
  if (cursor < text.length) {
    parts.push({ kind: 'text', text: text.slice(cursor) });
  }
  return parts;
}
