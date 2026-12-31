import { EditorView } from '@codemirror/view';
import { CHEVRON_SIZE, ICON_SIZE, ICON_STROKE } from '../../../../shared/icon-make';
import { SPAN_COLORS, SPAN_COLOR_TOKENS, spanColorClass } from '../../../../shared/markdown/color-span';

/** req-432: `[text]{.red}` -- one rule per palette colour; also the table cells' markdown-it spans. */
const spanColorRules = Object.fromEntries(SPAN_COLORS.map((color) => [`.${spanColorClass(color)}`, { color: SPAN_COLOR_TOKENS[color] }]));

/** One level of a list, at any text size ("Washi & Sumi", owner 2026-12-16). */
const LIST_STEP = 24;
/** The marker's column: one step, wider only where the list counts past 9, so its numbers end on one line and its text starts on one. */
const LIST_COLUMN = `max(${LIST_STEP}px, calc(var(--lp-li-digits, 1) * 1ch + 0.25em + 8px))`;
/** Inks diluted from the body's, so each theme keeps its own temperature. */
const wash = (percent: number): string => `color-mix(in srgb, var(--text-primary) ${percent}%, transparent)`;
/** The first column starts on the text's edge, so the room stands to the right of a cell. */
const TABLE_PAD = '6px 20px 6px 0';
const MONO = "'Cascadia Mono', var(--font-mono)";

/**
 * Styling for the Live Preview decorations (`lp-*` classes). This must be an
 * `EditorView.theme`, not component CSS: the widget DOM is created by
 * CodeMirror, so Angular's emulated view encapsulation would never match it.
 * Values read the same design tokens as `editor-theme.ts`.
 */
export const livePreviewTheme = EditorView.theme(
  {
    ...spanColorRules,
    // The expanded frontmatter block (`---` ... `---`) reads as plain grey
    // body text, matching `.cm-fm-line` in source mode -- no mono, no dimming.
    // The `span` rule (0,0,1,1) overrides the per-token highlight spans:
    // without a frontmatter parser, Lezer-Markdown tags the block as a Setext
    // H2, so each line otherwise gets heading weight/size + inline colours.
    '.lp-frontmatter': {
      color: 'var(--text-3)',
    },
    '.lp-frontmatter span': {
      color: 'var(--text-3)',
      fontWeight: '400',
      fontStyle: 'normal',
      fontSize: '1em',
      fontFamily: 'var(--font-sans)',
      textDecoration: 'none',
    },

    // A plain quote's typography lives on its lines, not on the `quote`
    // token: a callout is a quote too, and its body reads upright in the
    // editor's font. Inline code and emphasis keep their own token styles.
    // req-474: a plain quote reads upright in the editor's sans too; its bar
    // is neutral (owner's template, 2026-12-16; accent-tinted before).
    '.lp-quote': {
      borderLeft: '2px solid color-mix(in srgb, var(--text-4) 55%, transparent)',
      marginLeft: 'var(--lp-edge, 6px)',
      paddingLeft: '16px',
      color: 'var(--text-3)',
    },

    '.lp-inline-code': {
      background: wash(6),
      borderRadius: '3px',
      padding: '1px 4px',
      // The mono face has its own metrics: at the line's 1.6 its box stood above the body's strut (D-325).
      lineHeight: '1',
    },
    '.lp-inline-code, .lp-inline-code span, .lp-code, .lp-code span': {
      fontFamily: MONO,
      // Cascadia draws darker than the body's face: its 350 is the same grey as Segoe's 400.
      fontWeight: '350',
      fontVariantLigatures: 'none',
    },

    '.lp-code': {
      margin: '0 2px 0 var(--lp-edge, 6px)',
      background: wash(5),
      fontFamily: 'var(--font-mono)',
      fontSize: '0.9em',
      padding: '0 12px',
    },
    '.lp-code-first': {
      borderRadius: 'var(--radius-control) var(--radius-control) 0 0',
      paddingTop: '6px',
      position: 'relative',
    },
    // The rhythm (`rhythm.ts`): a heading stands 32 px below what came before and 8 px above its own text.
    '&.cm-view .lp-gap': { height: '14px', lineHeight: '14px', fontSize: '0' },
    '&.cm-view .lp-gap-head': { height: '0', lineHeight: '0', fontSize: '0', overflow: 'hidden' },
    '&.cm-view .lp-head-1': { paddingBottom: '12px' },
    '&.cm-view .lp-head-2': { paddingTop: '32px', paddingBottom: '8px' },
    '&.cm-view .lp-head-3': { paddingTop: '24px', paddingBottom: '6px' },
    '&.cm-view .lp-head-4, &.cm-view .lp-head-5, &.cm-view .lp-head-6': { paddingTop: '18px', paddingBottom: '4px' },
    // In Live Preview a blank row stays a row for the caret, only lower, and always the same: a row that grew under
    // the caret would move the text below at every step.
    '&:not(.cm-view) .lp-gap, &:not(.cm-view) .lp-gap-head': { lineHeight: '16px' },
    // ...except the one the caret stands in: it is a text row's height already, so typing the first letter moves nothing.
    '&:not(.cm-view) .lp-gap-caret': { lineHeight: '1.6' },
    '&:not(.cm-view) .lp-head-2': { paddingTop: '16px' },
    '&:not(.cm-view) .lp-head-3': { paddingTop: '8px' },
    // A link is told by its line too, not by its colour alone.
    '.cm-lp-link': {
      textDecoration: 'underline',
      textDecorationThickness: '1px',
      textDecorationColor: 'color-mix(in srgb, var(--accent-fg) 45%, transparent)',
      textUnderlineOffset: '3px',
    },
    '.cm-lp-link:hover': { textDecorationColor: 'currentColor' },
    // View never opens a fence, so its two hidden rows are the block's padding and no empty lines.
    '&.cm-view .lp-code-first, &.cm-view .lp-code-last': {
      height: '10px',
      padding: '0 12px',
      lineHeight: '10px',
    },
    // The language stands on a row of its own, never over the code.
    '&.cm-view .lp-code-first[data-lang]': { height: '24px' },
    // Language badge on the block's right, from the fence's info string.
    '.lp-code-first[data-lang]::after': {
      content: 'attr(data-lang)',
      position: 'absolute',
      right: '10px',
      top: '5px',
      fontSize: 'var(--fs-text)',
      letterSpacing: '0.04em',
      color: 'var(--text-6)',
      fontFamily: 'var(--font-mono)',
      pointerEvents: 'none',
    },
    '.lp-code-last': {
      borderRadius: '0 0 var(--radius-control) var(--radius-control)',
      paddingBottom: '6px',
    },

    // req-474 (board `editor-reading`): a list item, bullet or number, hangs in one
    // column per level (`LIST_COLUMN`). The line's padding is the text edge; `text-indent` pulls the
    // first row back by one column, where the bullet (or the checkbox) sits.
    // Wrapped rows start at the padding, under the text. `--lp-edge` is the
    // line's own side padding: a surface whose lines have none sets it to 0.
    '.cm-line.lp-li': {
      paddingLeft: `calc(var(--lp-edge, 6px) + ${LIST_STEP}px * var(--lp-li-depth, 0) + ${LIST_COLUMN})`,
      textIndent: `calc(-1 * ${LIST_COLUMN})`,
      paddingBottom: '4px',
    },
    // The caret on the item: the raw indentation and `- ` fill the columns
    // they stand for (`.lp-li-src`), so the text stays where it was.
    '.cm-line.lp-li-raw': {
      textIndent: `calc(-${LIST_STEP}px * var(--lp-li-depth, 0) - ${LIST_COLUMN})`,
    },
    '.lp-li-src': {
      display: 'inline-block',
      minWidth: `calc(${LIST_STEP}px * var(--lp-li-depth, 0) + ${LIST_COLUMN})`,
      textIndent: '0',
      whiteSpace: 'pre',
    },
    '.lp-bullet': {
      position: 'relative',
      display: 'inline-block',
      width: LIST_COLUMN,
      height: '1.6em',
      verticalAlign: 'top',
      textIndent: '0',
    },
    '.lp-bullet::before': {
      content: '""',
      position: 'absolute',
      left: '1px',
      top: 'calc(0.8em - 2px)',
      width: '6px',
      height: '6px',
      borderRadius: '50%',
      background: 'var(--text-4)',
    },
    '.lp-bullet-ring::before': {
      boxSizing: 'border-box',
      border: '1.25px solid var(--text-4)',
      background: 'transparent',
    },
    '.lp-bullet-dash::before': {
      top: '0.8em',
      width: '8px',
      height: '1.5px',
      borderRadius: '0',
    },
    // The number stands right-aligned in the width of the list's widest one: the widest begins on the text's edge.
    '.lp-number': {
      display: 'inline-block',
      boxSizing: 'border-box',
      width: LIST_COLUMN,
      paddingRight: `calc(${LIST_COLUMN} - var(--lp-li-digits, 1) * 1ch - 0.25em)`,
      textAlign: 'right',
      verticalAlign: 'top',
      textIndent: '0',
      whiteSpace: 'pre',
      fontVariantNumeric: 'tabular-nums',
      color: 'var(--text-4)',
    },

    // req-473: the drawn box (`shared/markdown/check-box.ts`) in the item's
    // column, centred on the 24 px line.
    '.lp-task': {
      display: 'inline-flex',
      alignItems: 'center',
      boxSizing: 'border-box',
      width: LIST_COLUMN,
      height: '1.6em',
      verticalAlign: 'top',
      textIndent: '0',
      cursor: 'pointer',
    },

    // A checked `- [x]` task: strike the text and mute it, the way a
    // done item reads in Obsidian / a paper list.
    '.lp-task-done': {
      textDecoration: 'line-through',
      textDecorationThickness: '1px',
      textDecorationColor: wash(45),
      color: 'var(--text-3)',
    },
    '.lp-hr': {
      display: 'inline-block',
      width: '100%',
      verticalAlign: 'middle',
      borderTop: `1px solid ${wash(22)}`,
    },

    '.lp-image': {
      position: 'relative',
      display: 'inline-block',
      lineHeight: '0',
    },
    '.lp-image img': {
      maxWidth: '100%',
      borderRadius: 'var(--radius-chip)',
      verticalAlign: 'text-bottom',
    },
    // An all-but-invisible picture: a box big enough for the hover buttons,
    // outlined so there is something to aim at. The picture is not scaled.
    '.lp-image-tiny': {
      minWidth: '72px',
      minHeight: '32px',
      outline: '1px dashed var(--border-strong)',
      borderRadius: 'var(--radius-chip)',
    },
    '.lp-image-missing': {
      color: 'var(--text-faint)',
      fontStyle: 'italic',
    },
    // Corner grip -> drag to resize (rewrites `![alt|W]`).
    '.lp-resize': {
      position: 'absolute',
      right: '-4px',
      bottom: '-4px',
      width: '14px',
      height: '14px',
      borderRadius: '3px',
      background: 'var(--accent)',
      border: '2px solid var(--bg-editor)',
      cursor: 'nwse-resize',
      opacity: '0',
      transition: 'opacity 0.12s ease',
      touchAction: 'none',
    },
    '.lp-image:hover .lp-resize': {
      opacity: '1',
    },

    // A rendered ```mermaid diagram. Spacing is `padding`, not
    // `margin`: this is the root of a `block: true` replace widget and
    // CodeMirror's height measurement ignores a block widget's own margin
    // (see `.cm-fm-pill` in `frontmatter-fold.ts`), which would drift the
    // gutter / click hit-testing for every line below the diagram.
    '.lp-mermaid': {
      position: 'relative',
      display: 'block',
      margin: '0',
      padding: '16px 12px',
      background: 'var(--bg-bar)',
      borderRadius: 'var(--radius-control)',
      overflowX: 'auto',
      textAlign: 'center',
    },
    '.lp-mermaid svg': {
      maxWidth: '100%',
      height: 'auto',
    },
    '.lp-mermaid-pending': {
      color: 'var(--text-faint)',
      fontStyle: 'italic',
      fontSize: '0.9em',
    },
    '.lp-mermaid-error': {
      margin: '0',
      textAlign: 'left',
      whiteSpace: 'pre-wrap',
      fontFamily: 'var(--font-mono)',
      fontSize: '0.85em',
      color: 'var(--danger, #e48781)',
      // The whole box is a hit target back into the fenced source.
      cursor: 'pointer',
    },

    // A rendered ```plantuml fence (req-654c) wears Mermaid's box; the
    // diagram is an <img> of PlantUML's SVG. Without a renderer the source
    // shows in the text colour, the quiet line under it.
    '.lp-plantuml-img': {
      maxWidth: '100%',
      height: 'auto',
    },
    '.lp-plantuml-source': {
      color: 'var(--text-primary)',
    },
    '.lp-plantuml-note': {
      marginTop: '8px',
      textAlign: 'left',
      color: 'var(--text-faint)',
    },

    // The places of a ```map fence (`place-map.css` draws them): padding and
    // no margin, for the same reason as Mermaid's box.
    '.lp-map': {
      position: 'relative',
      padding: '4px 2px 4px 6px',
    },

    // An embedded PDF rendered by the built-in (PDFium) viewer.
    // Inline replace decoration like `.lp-image`, full column wide; the
    // height is a variable so it stays themable without code.
    '.lp-pdf': {
      position: 'relative',
      display: 'inline-block',
      width: '100%',
    },
    '.lp-pdf-name': {
      display: 'block',
      lineHeight: '1.4',
      fontFamily: 'var(--font-mono)',
      fontSize: 'var(--fs-text)',
      color: 'var(--text-faint)',
      padding: '0 0 2px',
      overflowWrap: 'anywhere',
    },
    '.lp-pdf-frame': {
      display: 'block',
      width: '100%',
      height: 'var(--lp-pdf-height, 480px)',
      border: '1px solid var(--border-strong)',
      borderRadius: 'var(--radius-chip)',
      background: 'var(--bg-bar)',
    },
    '.lp-pdf-pending': {
      color: 'var(--text-faint)',
      fontStyle: 'italic',
      fontSize: '0.9em',
    },
    '.lp-pdf-error': {
      margin: '0',
      textAlign: 'left',
      whiteSpace: 'pre-wrap',
      fontFamily: 'var(--font-mono)',
      fontSize: '0.85em',
      color: 'var(--danger, #e48781)',
      // The whole box is a hit target back into the embed's source line.
      cursor: 'pointer',
    },

    '.lp-table': {
      padding: '2px var(--lp-edge, 6px)',
      cursor: 'default',
      overflowX: 'auto',
    },
    '.lp-table table, .lp-html table': {
      borderCollapse: 'collapse',
      fontSize: '0.95em',
    },
    // A cell's padding is the app's token (`--drey-table-cell-pad`, req-726): the desktop's root font size
    // follows its chrome text, so in rem the padding grew with it. The default is what 0.35rem 0.7rem were at
    // a 16 px root -- Mission Control's, which sets no token (req-730 takes it there).
    '.lp-table th, .lp-table td, .lp-html th, .lp-html td': {
      border: '0',
      borderBottom: `1px solid ${wash(13)}`,
      padding: TABLE_PAD,
      textAlign: 'left',
      overflowWrap: 'break-word',
      wordBreak: 'normal',
      verticalAlign: 'top',
      fontVariantNumeric: 'tabular-nums',
    },
    '.lp-table th, .lp-html th': {
      borderBottomColor: wash(40),
      fontWeight: '600',
      color: 'var(--text-3)',
    },
    // The cell editor (req-596): the input takes the cell's padding and font, so the text
    // does not jump; the one new ink is the accent focus ring. The cell grows with the text.
    '.lp-table td, .lp-table th': {
      cursor: 'text',
    },
    '.lp-table:focus': {
      outline: 'none',
    },
    '.lp-table td.lp-cell-editing, .lp-table th.lp-cell-editing': {
      padding: '0',
    },
    '.lp-cell-input': {
      display: 'block',
      boxSizing: 'border-box',
      width: '100%',
      fieldSizing: 'content',
      margin: '0',
      padding: TABLE_PAD,
      border: '0',
      outline: 'none',
      font: 'inherit',
      color: 'var(--text-primary)',
      background: 'transparent',
      boxShadow: 'inset 0 0 0 1.5px var(--accent-ring)',
    },
    // A drag across cells selects them as a rectangle, in the selection fill every text uses.
    '.lp-table.lp-cell-dragging': {
      userSelect: 'none',
    },
    '.lp-table td.lp-cell-sel, .lp-table th.lp-cell-sel': {
      background: 'color-mix(in srgb, var(--accent) 30%, transparent)',
    },
    // A cell formula without a value (req-597) shows `#ERR` in the quiet ink; the reason is the cell's title.
    '.lp-table td.lp-formula-error': {
      color: 'var(--text-4)',
    },

    '.lp-html': {
      padding: '2px 0',
    },
    '.lp-html img': {
      maxWidth: '100%',
      borderRadius: 'var(--radius-chip)',
    },
    '.lp-html a': {
      color: 'var(--accent-fg)',
    },
    '.lp-html summary': {
      cursor: 'pointer',
      color: 'var(--text-primary)',
    },
    '.lp-html details': {
      background: 'var(--hover-bg)',
      borderRadius: 'var(--radius-control)',
      padding: '6px 10px',
    },

    '.lp-table, .lp-html, .lp-mermaid': {
      position: 'relative',
    },

    // The hover corner cluster on a rendered block: the `</>` "View source"
    // button and, where present, the zoom lens -- a flex row so the two
    // sit side by side instead of stacking in the same corner. The
    // `.lp-resize` grip stays its own separate bottom-right element.
    '.lp-tools': {
      position: 'absolute',
      top: '4px',
      right: '4px',
      display: 'flex',
      gap: '4px',
      opacity: '0',
      transition: 'opacity 0.12s ease',
    },
    '.lp-table:hover .lp-tools, .lp-html:hover .lp-tools, .lp-mermaid:hover .lp-tools, .lp-map:hover .lp-tools, .lp-image:hover .lp-tools, .lp-pdf:hover .lp-tools':
      {
        opacity: '1',
      },
    '.lp-edit, .lp-lens, .lp-stop, .lp-width': {
      display: 'inline-flex',
      padding: '3px',
      border: '0',
      borderRadius: 'var(--radius-control)',
      background: 'var(--hover-bg)',
      color: 'var(--text-6)',
      cursor: 'pointer',
    },
    '.lp-edit:hover, .lp-lens:hover, .lp-stop:hover, .lp-width:hover': {
      color: 'var(--text-primary)',
      background: 'var(--hover-bg-strong)',
    },
    // A button that is on shows it by its lines; one with nothing to do stays, greyed (its title says why).
    ".lp-width[aria-pressed='true']": {
      color: 'var(--toggle-on)',
    },
    ".lp-width[aria-disabled='true'], .lp-mermaid-action[aria-disabled='true']": {
      color: 'var(--text-4)',
      background: 'var(--hover-bg)',
      cursor: 'default',
      opacity: '0.6',
    },
    // Reached by keyboard, the tools show without the pointer.
    '.lp-tools:has(:focus-visible)': {
      opacity: '1',
    },

    // The revealed-source container: while an embed's raw Markdown is shown
    // for editing, its line(s) get a rounded box so the active-line
    // highlight reads as "in scope" rather than running full-bleed. Border
    // only + near-transparent fill, so it composes over `.lp-code*` (a
    // revealed mermaid fence) and `.cm-activeLine`.
    '.lp-reveal': {
      background: 'var(--hover-bg)',
      borderLeft: '1px solid var(--border-strong)',
      borderRight: '1px solid var(--border-strong)',
    },
    '.lp-reveal-first': {
      borderTop: '1px solid var(--border-strong)',
      borderTopLeftRadius: 'var(--radius-control)',
      borderTopRightRadius: 'var(--radius-control)',
      paddingTop: '2px',
    },
    '.lp-reveal-last': {
      borderBottom: '1px solid var(--border-strong)',
      borderBottomLeftRadius: 'var(--radius-control)',
      borderBottomRightRadius: 'var(--radius-control)',
      paddingBottom: '2px',
    },
    // The read-only render kept below an image's markup while it is revealed.
    '.lp-image-preview': {
      display: 'block',
      margin: '4px 0 2px',
    },
    // The PDF counterpart -- no tools, just the frame.
    '.lp-pdf-preview': {
      display: 'block',
      margin: '4px 0 2px',
    },

    // -- Extended Markdown ------------------------------------------------
    // `==highlight==`: a translucent amber wash that reads on both themes.
    '.lp-mark': {
      background: 'rgba(255, 213, 79, 0.26)',
      borderRadius: '2px',
      padding: '0.05em 0.1em',
    },
    '.lp-sub': {
      verticalAlign: 'sub',
      fontSize: '0.72em',
    },
    '.lp-sup': {
      verticalAlign: 'super',
      fontSize: '0.72em',
    },

    // `[^footnote]` refs render as a small accent superscript.
    '.lp-footnote-ref': {
      color: 'var(--accent-fg)',
      fontSize: '0.72em',
      lineHeight: '1',
      cursor: 'default',
    },
    // A definition block: muted, slightly smaller, with its number mark.
    '.lp-footnote-def': {
      color: 'var(--text-4)',
      fontSize: '0.92em',
      borderLeft: '2px solid color-mix(in srgb, var(--text-4) 55%, transparent)',
      paddingLeft: '10px',
    },
    '.lp-footnote-def-first': {
      paddingTop: '1px',
    },

    // Callouts (GitHub alerts / Obsidian callouts)
    // (req-489,
    // owner 2026-11-23): a 3 px bar in the family colour down the left edge,
    // the icon and the title in that colour, and one neutral fill
    // (`--callout-fill`) for every kind -- no tinted wash, no title band.
    // The colours are the callout palette of their own (`--callout-note`
    // ...), clear mid-tones never mixed toward grey. The body reads in the
    // editor's own font, upright. The bar is a shadow, not a border, so the
    // lines keep their box and the text does not shift.
    '.cm-line.lp-callout': {
      background: 'var(--callout-fill)',
      boxShadow: 'inset 3px 0 0 var(--lp-callout-color)',
      color: 'var(--text-2)',
      fontFamily: 'var(--font-sans)',
      fontStyle: 'normal',
      margin: '0 2px 0 var(--lp-edge, 6px)',
      padding: '0 16px 0 17px',
    },
    '.cm-line.lp-callout-first': {
      color: 'var(--lp-callout-color)',
      fontWeight: '600',
      paddingTop: '7px',
      paddingBottom: '2px',
      borderTopRightRadius: '6px',
    },
    '.cm-line.lp-callout-body-first': {
      paddingTop: '0',
    },
    '.cm-line.lp-callout-last': {
      paddingBottom: '8px',
      borderBottomRightRadius: '6px',
    },
    // A lone title line (empty or folded callout).
    '.cm-line.lp-callout-first.lp-callout-last': {
      paddingBottom: '7px',
    },
    // Family colours: the callout palette (src/styles.css, and the same tokens
    // in Mission Control's stylesheet).
    '.lp-callout-note, .lp-callout-info, .lp-callout-todo': {
      '--lp-callout-color': 'var(--callout-note)',
    },
    '.lp-callout-abstract, .lp-callout-tip, .lp-callout-success': {
      '--lp-callout-color': 'var(--callout-tip)',
    },
    '.lp-callout-question': { '--lp-callout-color': 'var(--callout-question)' },
    '.lp-callout-warning': { '--lp-callout-color': 'var(--callout-warning)' },
    '.lp-callout-failure, .lp-callout-danger, .lp-callout-bug, .lp-callout-caution': {
      '--lp-callout-color': 'var(--callout-caution)',
    },
    '.lp-callout-important': { '--lp-callout-color': 'var(--callout-important)' },
    '.lp-callout-example': { '--lp-callout-color': 'var(--callout-example)' },
    '.lp-callout-quote': { '--lp-callout-color': 'var(--callout-grey, var(--text-4))' },
    '.lp-callout-title': {
      display: 'inline-flex',
      alignItems: 'center',
      gap: '6px',
      verticalAlign: 'middle',
      color: 'var(--lp-callout-color)',
      fontWeight: '600',
    },
    '.lp-callout-title-text': {
      color: 'var(--lp-callout-color)',
      fontWeight: '600',
    },
    // The title widget sits before the custom title's text: its gap.
    '.lp-callout-title:not(:has(.lp-callout-label))': {
      marginRight: '8px',
    },
    '.lp-callout-icon, .lp-callout-chevron-icon': {
      flex: 'none',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: String(ICON_STROKE),
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
    },
    '.lp-callout-icon': {
      width: `${ICON_SIZE}px`,
      height: `${ICON_SIZE}px`,
    },
    '.lp-callout-foldable': {
      cursor: 'pointer',
    },
    '.lp-callout-chevron': {
      display: 'inline-flex',
      alignItems: 'center',
      verticalAlign: 'middle',
      marginLeft: '6px',
      color: 'var(--text-6)',
    },
    '.lp-callout-chevron-icon': {
      width: `${CHEVRON_SIZE}px`,
      height: `${CHEVRON_SIZE}px`,
    },
    // A folded callout's body lines leave the layout (req-54).
    '.cm-line.lp-callout-folded': {
      display: 'none',
    },

    // Math (KaTeX, `math-widget.ts`). Display blocks center in a padded
    // box like a mermaid diagram; inline math sits on the text line.
    '.lp-math-block': {
      position: 'relative',
      display: 'block',
      margin: '0',
      padding: '10px 12px',
      background: 'var(--bg-bar)',
      borderRadius: 'var(--radius-control)',
      overflowX: 'auto',
      textAlign: 'center',
    },
    '.lp-math-block .katex-display': {
      margin: '0',
    },
    '.lp-math-block:hover .lp-tools, .lp-math-inline:hover .lp-tools': {
      opacity: '1',
    },
    '.lp-math-inline': {
      position: 'relative',
    },
    '.lp-math-pending': {
      color: 'var(--text-faint)',
      fontStyle: 'italic',
    },
    '.lp-math-error': {
      color: 'var(--danger, #e48781)',
      fontFamily: 'var(--font-mono)',
      fontSize: '0.85em',
      whiteSpace: 'pre-wrap',
      // The whole box is a hit target back into the formula's source.
      cursor: 'pointer',
    },
    '.lp-math-src': {
      color: 'var(--text-4)',
      fontFamily: 'var(--font-mono)',
      fontSize: '0.9em',
    },
    // Typeset formulas slightly larger than the mono source they replace.
    '.lp-math-typeset .katex, .lp-math-display .katex': {
      fontSize: '1.05em',
    },
    // Inline, KaTeX's own line height (1.2 of the larger font) made the line 0.15 px higher than a plain one
    // (req-427, D-299); its struts still give the formula its height.
    '.lp-math-typeset .katex': {
      lineHeight: '0',
    },
  },
  { dark: true },
);
