import { HighlightStyle, syntaxHighlighting, type TagStyle } from '@codemirror/language';
import { EditorView } from '@codemirror/view';
import { tags as t } from '@lezer/highlight';
import { codeTags } from './code-tags';

/** The token classes of the code palette; each is one `--code-<class>` token in `src/styles.css`. */
export const CODE_CLASSES = [
  'keyword',
  'string',
  'number',
  'constant',
  'comment',
  'function',
  'type',
  'variable',
  'property',
  'operator',
  'punctuation',
  'tag',
  'regex',
  // Roles added by req-976: in Muted each reads as the class it was part of before.
  'control',
  'doc-comment',
  'builtin',
  'interface',
  'field',
  'parameter',
  'namespace',
  'attribute',
] as const;
export type CodeClass = (typeof CODE_CLASSES)[number];

const code = (name: CodeClass): string => `var(--code-${name})`;

/**
 * The code palette (req-361): one colour per token class, the same class
 * the same colour in every language and every place code shows. Colourful
 * on purpose -- the colours carry meaning; this is the one exception to
 * the restrained chrome (`docs/agents/ui.md`), for code only. The colours are the
 * `--code-*` tokens, one palette per theme (`src/styles.css`).
 *
 * Every highlight style of the three bespoke themes spreads these rules,
 * and `preview-highlight.ts` forwards them inline, so a code tab, a fence
 * in any editor mode, a markdown-it render and `ui.highlightCode` agree.
 *
 * The set must stay COMPLETE for the tags the common languages emit (the
 * guard is `editor-theme.spec.ts`): a tag it misses falls through to
 * `basicSetup`'s light-background default, unreadable on a dark surface.
 * A rule names the parent tag where its children share the class
 * (`operator` covers `derefOperator`, `punctuation` the brackets,
 * `keyword` the control and module keywords, `number` integer and float).
 */
export const codePaletteRules: readonly TagStyle[] = [
  // `name` is the generic parent of the identifier tags -- a grammar that
  // emits it bare still reads as an identifier.
  { tag: [t.variableName, t.name], color: code('variable') },
  { tag: codeTags.parameter, color: code('parameter') },
  { tag: [t.propertyName, t.attributeName], color: code('property') },
  { tag: codeTags.field, color: code('field') },
  { tag: t.operator, color: code('operator') },
  { tag: t.punctuation, color: code('punctuation') },
  { tag: [t.comment, t.documentMeta], color: code('comment'), fontStyle: 'italic' },
  { tag: t.docComment, color: code('doc-comment'), fontStyle: 'italic' },
  { tag: [t.keyword, t.modifier, t.self], color: code('keyword') },
  { tag: t.controlKeyword, color: code('control') },
  { tag: [t.bool, t.atom, t.null, t.constant(t.variableName)], color: code('constant') },
  // `literal` is the parent of string, character and number: named here
  // so a bare literal is coloured, the number rule below then wins.
  {
    tag: [t.literal, t.string, t.special(t.string), t.character, t.attributeValue, t.inserted],
    color: code('string'),
  },
  { tag: [t.regexp, t.escape, t.meta, t.annotation], color: code('regex') },
  { tag: codeTags.attribute, color: code('attribute') },
  { tag: [t.number, t.unit, t.color], color: code('number') },
  { tag: [t.typeName, t.className, t.labelName], color: code('type') },
  { tag: t.standard(t.typeName), color: code('builtin') },
  { tag: codeTags.interface, color: code('interface') },
  { tag: t.namespace, color: code('namespace') },
  {
    tag: [
      t.function(t.variableName),
      t.function(t.propertyName),
      t.function(t.definition(t.variableName)),
      t.macroName,
    ],
    color: code('function'),
  },
  { tag: [t.tagName, t.deleted, t.invalid], color: code('tag') },
];

/**
 * Typography for the **source** editor. The rendered "preview" view is a
 * separate markdown-it render (see `Editor.renderedHtml`) styled by
 * `editor.css`; this styles the CodeMirror surface so editing the raw
 * Markdown still reads well -- headings large (with the `#` visible), code
 * monospace, links in the accent colour, syntax marks dim. The heading
 * typeface is `--drey-heading-font`, which `Editor` sets on its host from
 * the Settings -> Appearance choice (default: the body sans font).
 *
 * Values are migrated from the old `.doc` rules; `oneDark` is dropped.
 * `basicSetup` still installs `defaultHighlightStyle` as a `{ fallback: true }`
 * layer, which only fills tags this style does not define.
 */
export const dreyHighlightStyle = HighlightStyle.define([
  // Heading COLORS only: the typography (per-level size/weight, one source
  // of truth) lives in `headingTypographyStyle` below, which survives
  // theme swaps — a published @uiw theme styles all heading levels
  // identically or not at all, which made h1-h6 indistinguishable (the
  // beta feedback). Sizes are `em`, relative to the `.cm-scroller` base in
  // `editorStructure` (the content text size, req-488), so they follow it.
  // H1 to H4 are told by size and weight; H5 and H6 read in the quieter ink.
  { tag: t.heading1, color: 'var(--text-heading)' },
  { tag: t.heading2, color: 'var(--text-heading)' },
  { tag: t.heading3, color: 'var(--text-heading)' },
  { tag: t.heading4, color: 'var(--text-heading)' },
  { tag: t.heading5, color: 'var(--text-3)' },
  { tag: t.heading6, color: 'var(--text-3)' },
  { tag: t.strong, fontWeight: '600' },
  { tag: t.emphasis, fontStyle: 'italic' },
  { tag: t.strikethrough, textDecoration: 'line-through' },
  { tag: t.link, color: 'var(--accent-fg)' },
  { tag: t.url, color: 'var(--text-6)' },
  // req-427: line-height 1, so the smaller mono face never stretches its line past the body's 24 px.
  { tag: t.monospace, fontFamily: 'var(--font-mono)', fontSize: '0.9375em', lineHeight: '1' },
  { tag: t.quote, color: 'inherit' }, // typography on the `.lp-quote` line (callouts read upright)
  // req-474: `list` inherits -- @lezer/markdown tags a whole list with it, so an item read greyer than a
  // paragraph. Its text takes the body ink; the bullet is Live Preview's widget. (Named, not left out:
  // an unstyled tag falls through to basicSetup's light default, `editor-theme.spec.ts`.)
  { tag: t.list, color: 'inherit' },
  // The raw syntax marks (`#`, `**`, `>`, `---`, `` ` ``): dim but legible.
  { tag: [t.processingInstruction, t.contentSeparator], color: 'var(--text-faint)' },
  // Code: a code tab and the tokens inside fenced code (nested parsing
  // via `codeLanguages`, ADR-0009).
  ...codePaletteRules,
]);

/**
 * Per-level heading typography for BOTH source mode and Live Preview —
 * deliberately its own HighlightStyle, mounted OUTSIDE the theme
 * compartment with `Prec.high` (`markdown-surface.ts`): a published
 * `@uiw` theme styles all heading levels identically (bold + one colour)
 * or not at all, which flattened h1-h6 to body text. Declaring
 * typography ONLY -- no `color` -- keeps the cascade per-property, so the
 * active theme's heading colours still apply on top. Sizes are `em` off
 * the `.cm-scroller` base (`editorStructure`), and every level keys off
 * the same `--drey-heading-font` as the Drey theme always did.
 *
 * "Washi & Sumi" (req-989, owner 2026-12-16; before it every level but
 * H1 stood at the text size, req-488): 26, 21, 18 and 16 px at the default 16,
 * weight 600; h6 keeps its tracking to read as a label. The room around a
 * heading is the Live Preview theme's (`live-preview/rhythm.ts`). `--fs-h1` of
 * the desktop's `styles.css` mirrors H1's step; the two are changed together.
 */
export const headingTypographyStyle = HighlightStyle.define([
  {
    tag: t.heading1,
    fontFamily: 'var(--drey-heading-font)',
    fontWeight: '600',
    fontSize: '1.625em',
    lineHeight: '1.25',
    letterSpacing: '-0.01em',
  },
  ...([[t.heading2, '1.3125em'], [t.heading3, '1.125em'], [t.heading4, '1em'], [t.heading5, '1em']] as const).map(([tag, fontSize]) => ({
    tag,
    fontFamily: 'var(--drey-heading-font)',
    fontWeight: '600',
    fontSize,
    lineHeight: '1.3',
  })),
  {
    tag: t.heading6,
    fontFamily: 'var(--drey-heading-font)',
    fontWeight: '600',
    fontSize: '1em',
    letterSpacing: '0.04em',
  },
]);

/**
 * Layout skeleton for the CodeMirror surface -- the rules that must hold
 * whatever colour theme is active (the palette lives in a
 * swappable compartment; a published `@uiw` theme sets colours only and
 * never `display` / `height` / `overflow`). Kept OUT of the compartment and
 * mounted always-on so a published theme can't drop it. Its rules mostly
 * don't collide with a `@uiw` theme (which only sets colours), so ordering
 * is moot; where one *does* collide -- the `.cm-scroller` typeface -- the
 * selector is made specificity-heavier on purpose, because at equal
 * specificity the compartment's style module wins regardless of declaration
 * order (the same quirk `Prec.high` `gutterTheme` / `compactTheme` in
 * `markdown-surface.ts` work around).
 */
export const editorStructure = EditorView.theme({
  '&': { height: '100%' },
  // `--content-size` is the content text size (Settings -> Appearance,
  // req-488; 15 px where no one sets it, e.g. Mission Control). It is the ONE
  // size the whole surface keys off -- headings and code are `em` from here.
  // `--drey-editor-scale` is a leftover factor no one sets since req-475.
  '.cm-scroller': {
    overflow: 'auto',
    fontSize: 'calc(var(--content-size, 15px) * var(--drey-editor-scale, 1))',
    lineHeight: '1.6',
  },
  // The editor typeface (Settings -> Appearance, via `--font-sans` on the
  // `Editor` host). A published `@uiw` theme emits its own
  // `&.cm-editor .cm-scroller { font-family: <mono> }` (see `createTheme`),
  // and its style module -- living in the theme compartment, which sits
  // *earlier* in the extension list -- wins the cascade at equal specificity
  // (the same ordering quirk `compactTheme` works around with `Prec.high`).
  // So this selector is deliberately one class heavier (`.cm-editor` twice)
  // to outrank it outright -- a theme is picked for its colours, not to turn
  // prose into code.
  '&.cm-editor.cm-editor .cm-scroller': { fontFamily: 'var(--font-sans)' },
  // Full-width, left-aligned text column; the host's readable-line rule
  // (`src/styles.css`) caps a note's column, never a code tab's. Only side
  // padding keeps the text off the edges.
  '.cm-content': { padding: '26px 24px 32px' },
  // The wrapping column follows its pane (D-123). `.cm-content` is a flex item of `.cm-scroller`; with the default
  // `min-width: auto` it could not shrink below its min-content width, which after a dock drag sometimes still held
  // the width from before the drag (591 px of content in a 351 px pane, a sideways scrollbar that stayed). Lines wrap,
  // so the column never needs more than its pane.
  '.cm-content.cm-lineWrapping': { minWidth: '0' },
  // `basicSetup` mounts a line-number gutter and a fold gutter. The fold
  // column is always live (Obsidian-style collapsible headings); the
  // line-number column follows the meta bar's "Lines" toggle -- hidden here,
  // re-shown by the `Prec.high` `gutterTheme` compartment
  // (`markdown-surface.ts`) when the toggle is on.
  '.cm-gutters': {
    display: 'flex',
    backgroundColor: 'transparent',
    borderRight: 'none',
  },
  // `!important` beats the CM base `.cm-gutter { display: flex !important }`
  // (`.cm-lineNumbers` carries `.cm-gutter`). `gutterTheme` re-shows it, also
  // `!important`, `Prec.high` so it wins the toggle-on cascade.
  '.cm-lineNumbers': { display: 'none !important' },
  // The fold chevron column. The `.cm-gutterElement` box gets the same
  // vertical metrics as the line-number element (`gutterTheme`) so the
  // marker sits on the heading's first visual row and never reintroduces
  // the milestone-19a gutter drift. 18px + 15px glyph: the default marker
  // is nearly invisible at inherited size.
  '.cm-foldGutter .cm-gutterElement': {
    display: 'flex',
    alignItems: 'flex-start',
    justifyContent: 'center',
    width: '18px',
    padding: '0',
    lineHeight: 'calc(var(--content-size, 15px) * 1.6 * var(--drey-editor-scale, 1))',
    fontSize: '15px',
  },
  // Obsidian-ish reveal: the `⌄` marker (CM's default `foldGutter` renders a
  // `<span>` only on foldable lines) is invisible until the gutter is
  // hovered, except a *folded* section (`title` "Unfold line") keeps a
  // visible accent chevron so it stays discoverable.
  '.cm-foldGutter span': {
    color: 'var(--gutter)',
    cursor: 'pointer',
    opacity: '0',
    transition: 'opacity 80ms ease',
    fontSize: '15px',
    lineHeight: 1,
  },
  '.cm-gutters:hover .cm-foldGutter span': { opacity: '1' },
  '.cm-foldGutter span[title="Unfold line"]': {
    opacity: '1',
    color: 'var(--accent-fg)',
  },
  // The folded-content pill: CM's default is a light `#eee` chip, which
  // glares in the dark theme. Keep it a quiet "…" that still clicks to
  // unfold (the handler sits on the element, not the styling).
  '.cm-foldPlaceholder': {
    backgroundColor: 'transparent',
    border: 'none',
    color: 'var(--text-3)',
    margin: '0 0 0 6px',
    padding: '0 4px',
    fontFamily: 'var(--font-mono)',
    fontSize: 'var(--fs-text)',
  },
});

/**
 * The **Drey** colour palette for the CodeMirror surface, reading the app's
 * design tokens (`src/styles.css`). Palette only -- the layout skeleton is
 * `editorStructure`. This is what the theme compartment swaps out for a
 * published theme.
 */
export const dreyEditorTheme = EditorView.theme(
  {
    '&': {
      color: 'var(--text-2)',
      backgroundColor: 'var(--bg-main)',
    },
    // The caret is neutral text colour, decoupled from the highlight colour
    // (which can be any user hex): it must stay visible on every accent. The
    // drop cursor is drag chrome, not the caret -- it stays accent.
    '.cm-content': { caretColor: 'var(--text-primary)' },
    // CodeMirror's dotted focus outline: the caret and the column's frame say where he writes.
    '&.cm-focused': { outline: 'none' },
    '.cm-cursor': { borderLeftColor: 'var(--text-primary)' },
    '.cm-dropCursor': { borderLeftColor: 'var(--accent)' },
    // The focused-selection chain mirrors CodeMirror's own base rule
    // (`&dark.cm-focused > .cm-scroller > .cm-selectionLayer ...`) -- a
    // shorter selector loses to it and the selection fell back to its
    // near-black default.
    '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, &.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': {
      backgroundColor: 'color-mix(in srgb, var(--accent) 28%, transparent)',
    },
    // The Drey document look wants no active-line wash (a published theme
    // keeps its own, from `lineHighlight`).
    '.cm-activeLine, .cm-activeLineGutter': { backgroundColor: 'transparent' },
  },
  { dark: true },
);

/**
 * The FALLBACK highlight style (T-0051, plan decision 3): the palette a
 * token gets on a surface where NO main highlight style is active — and
 * the replacement for `basicSetup`'s `defaultHighlightStyle`, whose
 * light-background colors (#170-greens, #a11-reds) glare on the dark
 * surface (the documented trap). CodeMirror's fallback slot keeps only
 * the FIRST registered fallback style, so `markdown-surface.ts` mounts
 * this BEFORE `basicSetup` — registered after it, the light default
 * would keep the slot and the trap would stay. Dark-readable, reading
 * the same design tokens as `dreyHighlightStyle`; a published theme's
 * own (non-fallback) style still wins wherever one is active.
 */
export const dreyFallbackStyle = HighlightStyle.define([
  { tag: t.processingInstruction, color: 'var(--text-6)' },
  ...codePaletteRules,
  { tag: [t.link, t.url], color: 'var(--accent-fg)' },
  { tag: [t.heading1, t.heading2, t.heading3, t.heading4, t.heading5, t.heading6], color: 'var(--text-heading)' },
  { tag: [t.strong], fontWeight: '600' },
  { tag: [t.emphasis], fontStyle: 'italic' },
  { tag: [t.strikethrough], textDecoration: 'line-through' },
  { tag: [t.quote], color: 'inherit' },
  { tag: t.list, color: 'inherit' },
  { tag: t.contentSeparator, color: 'var(--text-5)' },
  { tag: [t.monospace], fontFamily: 'var(--font-mono)', fontSize: '0.9375em', lineHeight: '1' },
]);

/** Drey palette + highlight as one extension, added after `basicSetup` so it wins. */
export const dreyEditorLook = [dreyEditorTheme, syntaxHighlighting(dreyHighlightStyle)];
