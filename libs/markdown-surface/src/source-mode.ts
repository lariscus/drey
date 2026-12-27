import { markdownLanguage } from '@codemirror/lang-markdown';
import { HighlightStyle, language, syntaxHighlighting } from '@codemirror/language';
import { Facet, type EditorState, type Extension, type Range } from '@codemirror/state';
import { Decoration, EditorView, type DecorationSet } from '@codemirror/view';
import { tags as t } from '@lezer/highlight';

import { listMarkTag } from './markdown-extensions';
import { frontmatterEnd } from './markdown-frontmatter';

/**
 * Source mode of a Markdown document (req-361): plain source. Every
 * character keeps the size, weight, slant and typeface of monospace text;
 * the structure is told apart by colour alone. Nothing is rendered, folded
 * behind a widget or hidden.
 *
 * Three parts, all mounted by the mode compartment so Live Preview and the
 * reading view never see them:
 *  - the `cm-source` class on the editor, under which one rule set flattens
 *    whatever a theme, the heading typography or a decoration would format;
 *  - a highlighter that names the Markdown constructs with fixed
 *    `cm-src-*` classes (scoped to Markdown, so a fence's own language keeps
 *    the theme's palette), coloured from the `--syn-*` tokens;
 *  - the leading YAML frontmatter, which no parser reads, as line classes.
 *
 * A code tab also runs in Source mode: it gets the monospace face
 * (`cm-code`) and keeps its language's highlighting untouched.
 */

/** True while the surface shows a Markdown document as plain source. */
export const plainSource = Facet.define<boolean, boolean>({
  combine: (values) => values.some(Boolean),
});

function showsMarkdown(state: EditorState): boolean {
  return state.facet(language)?.name === markdownLanguage.name;
}

/** Later rules win where a character carries two classes (a mark inside a heading). */
export const sourceSyntaxStyle = HighlightStyle.define(
  [
    // A list item's text is body text (a theme may dim it): the first rule, so anything named below wins.
    { tag: t.list, class: 'cm-src-text' },
    { tag: t.processingInstruction, class: 'cm-src-mark' },
    { tag: listMarkTag, class: 'cm-src-list' },
    { tag: t.atom, class: 'cm-src-list' },
    { tag: t.contentSeparator, class: 'cm-src-rule' },
    { tag: t.quote, class: 'cm-src-quote' },
    { tag: t.emphasis, class: 'cm-src-emphasis' },
    { tag: t.strong, class: 'cm-src-strong' },
    { tag: t.strikethrough, class: 'cm-src-strike' },
    { tag: t.link, class: 'cm-src-link' },
    { tag: [t.url, t.string], class: 'cm-src-url' },
    { tag: t.labelName, class: 'cm-src-label' },
    { tag: t.monospace, class: 'cm-src-code' },
    { tag: [t.comment, t.escape, t.character], class: 'cm-src-meta' },
    { tag: t.heading, class: 'cm-src-strong' },
    {
      tag: [t.heading1, t.heading2, t.heading3, t.heading4, t.heading5, t.heading6],
      class: 'cm-src-heading',
    },
  ],
  { scope: markdownLanguage },
);

const frontmatterLine = Decoration.line({ class: 'cm-src-fm' });
const frontmatterFence = Decoration.line({ class: 'cm-src-fm cm-src-fm-fence' });
const frontmatterKey = Decoration.mark({ class: 'cm-src-fm-key' });
const FRONTMATTER_KEY = /^(\s*(?:-\s+)?)([^\s#:][^:]*):(?:\s|$)/;

/** The frontmatter's lines and keys (exported for the spec). */
export function sourceFrontmatterDecorations(state: EditorState): DecorationSet {
  if (!showsMarkdown(state)) {
    return Decoration.none;
  }
  const text = state.sliceDoc();
  const end = frontmatterEnd(text);
  if (end === 0) {
    return Decoration.none;
  }
  const deco: Range<Decoration>[] = [];
  const last = state.doc.lineAt(text[end - 1] === '\n' ? end - 1 : end).number;
  for (let n = 1; n <= last; n++) {
    const line = state.doc.line(n);
    if (n === 1 || n === last) {
      deco.push(frontmatterFence.range(line.from));
      continue;
    }
    deco.push(frontmatterLine.range(line.from));
    const key = FRONTMATTER_KEY.exec(line.text);
    if (key !== null) {
      const from = line.from + key[1].length;
      deco.push(frontmatterKey.range(from, from + key[2].length));
    }
  }
  return Decoration.set(deco, true);
}

const S = '&.cm-source';
const colour = (token: string, fallback: string): { color: string } => ({
  color: `var(--syn-${token}, var(${fallback}))`,
});

/**
 * The plain look. The flattening rules are `!important` on purpose: they
 * have to hold against any theme's highlight style (a published theme
 * bolds headings), the heading typography and whatever a plugin decorates.
 * The colour rules come after and are one class heavier than a theme's
 * generated token class, so they win without it.
 */
export const sourceTheme = EditorView.theme({
  [`${S}.cm-editor.cm-editor .cm-scroller, &.cm-code.cm-editor.cm-editor .cm-scroller`]: {
    fontFamily: 'var(--font-mono)',
  },
  [`${S} .cm-content`]: { fontWeight: '400', fontStyle: 'normal', fontVariantLigatures: 'none' },
  [`${S} .cm-line, ${S} .cm-line *`]: {
    font: 'inherit !important',
    letterSpacing: 'normal !important',
    textShadow: 'none !important',
    textTransform: 'none !important',
    verticalAlign: 'baseline !important',
  },
  // The spelling squiggle is an editing aid, not formatting: it stays.
  [`${S} .cm-line *:not(.cm-spell-error):not(.cm-change-del):not(.cm-change-ins)`]: { textDecoration: 'none !important' },

  [`${S} .cm-src-text`]: { color: 'inherit' },
  [`${S} .cm-src-mark`]: colour('mark', '--text-5'),
  [`${S} .cm-src-list`]: colour('list', '--accent-fg'),
  [`${S} .cm-src-rule`]: colour('list', '--accent-fg'),
  [`${S} .cm-src-quote`]: colour('quote', '--text-3'),
  [`${S} .cm-src-emphasis`]: colour('emphasis', '--text-heading'),
  [`${S} .cm-src-strong`]: colour('strong', '--text-heading'),
  [`${S} .cm-src-strike`]: colour('meta', '--text-5'),
  [`${S} .cm-src-link`]: colour('link', '--accent-fg'),
  [`${S} .cm-src-url`]: colour('url', '--text-5'),
  [`${S} .cm-src-label`]: colour('key', '--text-4'),
  [`${S} .cm-src-code`]: colour('code', '--text-3'),
  [`${S} .cm-src-meta`]: colour('meta', '--text-5'),
  [`${S} .cm-src-heading`]: colour('heading', '--accent-fg'),

  // `[[wikilinks]]` and `#tag`s keep their marks (Ctrl-click still works)
  // and their colour; the pill's fill and the underlines go.
  [`${S} .cm-wikilink`]: colour('link', '--accent-fg'),
  [`${S} .cm-wikilink-unresolved`]: colour('meta', '--text-5'),
  [`${S} .cm-tag-pill, ${S} .cm-tag-pill:hover`]: {
    backgroundColor: 'transparent',
    borderRadius: '0',
    padding: '0',
  },

  // Lezer reads the frontmatter as a Setext heading; these outrank it.
  [`${S} .cm-src-fm span`]: { color: 'inherit' },
  [`${S} .cm-src-fm-fence, ${S} .cm-src-fm-fence span`]: colour('mark', '--text-5'),
  [`${S} .cm-src-fm .cm-src-fm-key, ${S} .cm-src-fm .cm-src-fm-key span`]: colour('key', '--text-4'),
});

/** What Source mode adds to a surface. */
export function sourceMode(): Extension {
  return [
    plainSource.compute([language], showsMarkdown),
    // A code or plain-text tab runs in Source mode too: it gets the code
    // typeface and nothing else of this look (its comments keep their slant).
    EditorView.editorAttributes.compute([language], (state): Record<string, string> => ({
      class: showsMarkdown(state) ? 'cm-source' : 'cm-code',
    })),
    syntaxHighlighting(sourceSyntaxStyle),
    EditorView.decorations.compute(['doc', language], sourceFrontmatterDecorations),
    sourceTheme,
  ];
}
