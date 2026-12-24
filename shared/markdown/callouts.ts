/**
 * GitHub-alert / Obsidian-callout markers, the pure half: which keywords
 * exist, how they map onto the palette, and how the first line of a
 * blockquote parses into `{ kind, title, fold }`.
 *
 * Syntax (both flavors agree on the shape):
 *
 * ```md
 * > [!NOTE] Optional custom title
 * > body paragraphs
 * ```
 *
 * Obsidian adds the fold suffix (`> [!NOTE]-` starts collapsed, `+`
 * open): the editor's Live Preview and reading view fold such a callout
 * on a click of its title (req-54); the exports render it open — a
 * printed page cannot fold. Keywords: GitHub's five
 * (NOTE, TIP, IMPORTANT, WARNING, CAUTION) are the canonical kinds;
 * Obsidian's aliases fold onto them so a vault written in either flavor
 * reads the same.
 */

/**
 * GitHub's five alert kinds — the toolbar's callout menu and the
 * Markdown renders (`callout-note`, … in exports and Mission Control).
 */
export type CalloutKind = 'note' | 'tip' | 'important' | 'warning' | 'caution';

/**
 * The fifteen keyword families the editor's Live Preview draws apart
 * (Obsidian's set plus GitHub's IMPORTANT and CAUTION): each has its own
 * line icon and colour (`lp-callout-<family>`); aliases join a family.
 */
export type CalloutFamily =
  | 'note'
  | 'abstract'
  | 'info'
  | 'todo'
  | 'tip'
  | 'success'
  | 'question'
  | 'warning'
  | 'failure'
  | 'danger'
  | 'bug'
  | 'example'
  | 'quote'
  | 'important'
  | 'caution';

export interface CalloutTypeInfo {
  /** Live Preview family: icon + colour. */
  family: CalloutFamily;
  /** GitHub kind: the renders' palette + CSS kind. */
  kind: CalloutKind;
  /** Fallback title when the marker carries none. */
  label: string;
  /** Glyph of the Markdown renders (an emoji, so the PDF export needs no icon runtime). */
  icon: string;
}

/** One stroke primitive of a 24x24 Lucide icon. */
export type CalloutIconShape =
  | { readonly kind: 'path'; readonly d: string }
  | { readonly kind: 'circle'; readonly cx: number; readonly cy: number; readonly r: number };

const path = (d: string): CalloutIconShape => ({ kind: 'path', d });
const ring: CalloutIconShape = { kind: 'circle', cx: 12, cy: 12, r: 10 };

/**
 * The Live Preview's line icon per family — Lucide path data (the app's
 * icon set, `src/app/icons/icon.ts`), drawn with a `currentColor` stroke.
 */
export const CALLOUT_ICONS: Readonly<Record<CalloutFamily, readonly CalloutIconShape[]>> = {
  note: [
    path('M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z'),
    path('m15 5 4 4'),
  ],
  abstract: [
    path('M9 2h6a1 1 0 0 1 1 1v2a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1z'),
    path('M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2'),
    path('M12 11h4'),
    path('M12 16h4'),
    path('M8 11h.01'),
    path('M8 16h.01'),
  ],
  info: [ring, path('M12 16v-4'), path('M12 8h.01')],
  todo: [ring, path('m9 12 2 2 4-4')],
  tip: [
    path('M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5'),
    path('M9 18h6'),
    path('M10 22h4'),
  ],
  success: [path('M20 6 9 17l-5-5')],
  question: [ring, path('M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3'), path('M12 17h.01')],
  warning: [
    path('m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3'),
    path('M12 9v4'),
    path('M12 17h.01'),
  ],
  failure: [ring, path('m15 9-6 6'), path('m9 9 6 6')],
  danger: [path('M13 2 3 14h9l-1 8 10-12h-9l1-8z')],
  bug: [
    path('m8 2 1.88 1.88'),
    path('M14.12 3.88 16 2'),
    path('M9 7.13v-1a3.003 3.003 0 1 1 6 0v1'),
    path('M12 20c-3.3 0-6-2.7-6-6v-3a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v3c0 3.3-2.7 6-6 6'),
    path('M12 20v-9'),
    path('M6.53 9C4.6 8.8 3 7.1 3 5'),
    path('M6 13H2'),
    path('M3 21c0-2.1 1.7-3.9 3.8-4'),
    path('M20.97 5c0 2.1-1.6 3.8-3.5 4'),
    path('M22 13h-4'),
    path('M17.2 17c2.1.1 3.8 1.9 3.8 4'),
  ],
  example: [path('M3 12h.01'), path('M3 18h.01'), path('M3 6h.01'), path('M8 12h13'), path('M8 18h13'), path('M8 6h13')],
  quote: [
    path('M16 3a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2 1 1 0 0 1 1 1v1a2 2 0 0 1-2 2 1 1 0 0 0-1 1v2a1 1 0 0 0 1 1 6 6 0 0 0 6-6V5a2 2 0 0 0-2-2z'),
    path('M5 3a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2 1 1 0 0 1 1 1v1a2 2 0 0 1-2 2 1 1 0 0 0-1 1v2a1 1 0 0 0 1 1 6 6 0 0 0 6-6V5a2 2 0 0 0-2-2z'),
  ],
  important: [ring, path('M12 8v4'), path('M12 16h.01')],
  caution: [
    path('M12 16h.01'),
    path('M12 8v4'),
    path('M15.312 2a2 2 0 0 1 1.414.586l4.688 4.688A2 2 0 0 1 22 8.688v6.624a2 2 0 0 1-.586 1.414l-4.688 4.688a2 2 0 0 1-1.414.586H8.688a2 2 0 0 1-1.414-.586l-4.688-4.688A2 2 0 0 1 2 15.312V8.688a2 2 0 0 1 .586-1.414l4.688-4.688A2 2 0 0 1 8.688 2z'),
  ],
};

/**
 * Keyword → kind. Uppercased before lookup (both flavors are
 * case-insensitive). GitHub's five keywords plus Obsidian's aliases.
 */
export const CALLOUT_TYPES: Readonly<Record<string, CalloutTypeInfo>> = {
  NOTE: { family: 'note', kind: 'note', label: 'Note', icon: '📝' },
  ABSTRACT: { family: 'abstract', kind: 'note', label: 'Abstract', icon: '📝' },
  SUMMARY: { family: 'abstract', kind: 'note', label: 'Summary', icon: '📝' },
  TLDR: { family: 'abstract', kind: 'note', label: 'TL;DR', icon: '📝' },
  INFO: { family: 'info', kind: 'note', label: 'Info', icon: 'ℹ️' },
  TODO: { family: 'todo', kind: 'note', label: 'Todo', icon: '📝' },
  TIP: { family: 'tip', kind: 'tip', label: 'Tip', icon: '💡' },
  HINT: { family: 'tip', kind: 'tip', label: 'Hint', icon: '💡' },
  SUCCESS: { family: 'success', kind: 'tip', label: 'Success', icon: '✅' },
  CHECK: { family: 'success', kind: 'tip', label: 'Check', icon: '✅' },
  DONE: { family: 'success', kind: 'tip', label: 'Done', icon: '✅' },
  IMPORTANT: { family: 'important', kind: 'important', label: 'Important', icon: '❗' },
  QUESTION: { family: 'question', kind: 'important', label: 'Question', icon: '❓' },
  HELP: { family: 'question', kind: 'important', label: 'Help', icon: '❓' },
  FAQ: { family: 'question', kind: 'important', label: 'FAQ', icon: '❓' },
  EXAMPLE: { family: 'example', kind: 'important', label: 'Example', icon: '🔨' },
  WARNING: { family: 'warning', kind: 'warning', label: 'Warning', icon: '⚠️' },
  CAUTION: { family: 'caution', kind: 'caution', label: 'Caution', icon: '🔴' },
  ATTENTION: { family: 'warning', kind: 'warning', label: 'Attention', icon: '⚠️' },
  FAILURE: { family: 'failure', kind: 'caution', label: 'Failure', icon: '❌' },
  FAIL: { family: 'failure', kind: 'caution', label: 'Fail', icon: '❌' },
  MISSING: { family: 'failure', kind: 'caution', label: 'Missing', icon: '❌' },
  DANGER: { family: 'danger', kind: 'caution', label: 'Danger', icon: '⚡' },
  ERROR: { family: 'danger', kind: 'caution', label: 'Error', icon: '⚡' },
  BUG: { family: 'bug', kind: 'caution', label: 'Bug', icon: '🐛' },
  QUOTE: { family: 'quote', kind: 'note', label: 'Quote', icon: '❝' },
  CITE: { family: 'quote', kind: 'note', label: 'Cite', icon: '❝' },
};

export interface CalloutMarker {
  kind: CalloutKind;
  /** The resolved type info (label/icon of the ACTUAL keyword, not the kind's). */
  info: CalloutTypeInfo;
  /** Custom title after the marker, `null` when the line carries none. */
  title: string | null;
  /** Obsidian fold suffix: `-` collapsed, `+` expanded; null = not foldable. */
  fold: '-' | '+' | null;
  /** Length of the marker token itself (`[!TYPE]` plus fold suffix). */
  length: number;
}

/** A marker at the start of `text` (the quote marks already stripped).
 * The title run stops at the end of the line — a blockquote's inline
 * content carries the following body lines behind a `\n`. */
const CALLOUT_MARKER = /^\[!([a-zA-Z]+)\]([+-])?[ \t]*([^\n]*)/;

/**
 * Parses `text` — the content of a blockquote's first line, leading
 * `>`/space already removed — as a callout marker. `null` for a plain
 * quote line.
 */
export function parseCalloutMarker(text: string): CalloutMarker | null {
  const match = CALLOUT_MARKER.exec(text);
  if (match === null) {
    return null;
  }
  const info = CALLOUT_TYPES[match[1].toUpperCase()];
  if (info === undefined) {
    return null;
  }
  const title = match[3].trim();
  return {
    kind: info.kind,
    info,
    title: title === '' ? null : title,
    fold: match[2] === '-' || match[2] === '+' ? (match[2] as '-' | '+') : null,
    // The marker token only (`[!TYPE]` + fold suffix) — match[0] would
    // swallow the custom title and any separating spaces.
    length: 3 + match[1].length + (match[2] === undefined ? 0 : 1),
  };
}
