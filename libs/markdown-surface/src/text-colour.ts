import { SPAN_COLORS, scanBracketedSpan, type SpanColor } from '../../../shared/markdown/color-span';

/**
 * Text color (req-440): the one picker of the toolbar's *A ▾* and the context menu's *Format ›*
 * writes a Pandoc bracketed span (req-432) — a theme colour as a class (`[text]{.blue}`, it follows
 * the theme); *no colour* takes the colour away. No free colour (owner ruling 2026-11-21). Pure:
 * text and selection in, one edit out.
 */

/** A palette colour by name. */
export type TextColour = SpanColor;

/** One change plus the selection afterwards (the shape of `toolbar-commands.ts`' `Edit`). */
export interface ColourEdit {
  readonly from: number;
  readonly to: number;
  readonly insert: string;
  readonly selFrom: number;
  readonly selTo: number;
}

/** The class a colour is written as. */
export function colourAttribute(colour: TextColour): string {
  return `.${colour}`;
}

/** The span around `from..to` on its line: its open, the content's end (`]`) and its end, or null. */
function spanAround(text: string, from: number, to: number): { open: number; close: number; end: number } | null {
  const lineStart = text.lastIndexOf('\n', from - 1) + 1;
  const lineEnd = text.indexOf('\n', from);
  const stop = lineEnd < 0 ? text.length : lineEnd;
  for (let i = text.indexOf('[', lineStart); i >= 0 && i < stop; i = text.indexOf('[', i + 1)) {
    const span = scanBracketedSpan(text, i);
    if (span === null) {
      continue;
    }
    const wholeSpan = from === i && to === span.end;
    if (wholeSpan || (from > i && to <= span.close)) {
      return { open: i, close: span.close, end: span.end };
    }
  }
  return null;
}

/** The colour of the span the selection sits in, or null — the picker marks it. */
export function textColourAt(text: string, from: number, to: number): TextColour | null {
  const around = spanAround(text, from, to);
  return around === null ? null : (scanBracketedSpan(text, around.open)?.color ?? null);
}

/** The attribute block without its palette class, every other attribute kept. */
function otherAttributes(block: string): string[] {
  const inner = block.slice(1, -1).trim();
  const tokens = inner.match(/[A-Za-z_][\w-]*="[^"]*"|\S+/g) ?? [];
  const palette = SPAN_COLORS.map((colour) => `.${colour}`);
  return tokens.filter((token) => !palette.includes(token));
}

/**
 * Colours the selection: inside a span (or exactly over one) the span takes the new colour, or
 * loses it when `colour` is null (the span goes when nothing else is left); otherwise the selection
 * is wrapped. An empty selection outside a span opens an empty one, the caret inside; *no colour*
 * there changes nothing.
 */
export function applyTextColour(text: string, from: number, to: number, colour: TextColour | null): ColourEdit {
  const around = spanAround(text, from, to);
  if (around !== null) {
    const content = text.slice(around.open + 1, around.close);
    const others = otherAttributes(text.slice(around.close + 1, around.end));
    const attrs = colour === null ? others : [colourAttribute(colour), ...others];
    if (attrs.length === 0) {
      return { from: around.open, to: around.end, insert: content, selFrom: around.open, selTo: around.open + content.length };
    }
    const insert = `[${content}]{${attrs.join(' ')}}`;
    return { from: around.open, to: around.end, insert, selFrom: around.open + 1, selTo: around.open + 1 + content.length };
  }
  if (colour === null) {
    return { from, to, insert: text.slice(from, to), selFrom: from, selTo: to };
  }
  const selected = text.slice(from, to);
  return { from, to, insert: `[${selected}]{${colourAttribute(colour)}}`, selFrom: from + 1, selTo: from + 1 + selected.length };
}
