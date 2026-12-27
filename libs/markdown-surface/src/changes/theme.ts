import { EditorView } from '@codemirror/view';

/** The tints and measures of the approved picture 02; every colour from the app's tokens. */
export const OLD_TINT = 'color-mix(in srgb, var(--danger) 11%, transparent)';
export const NEW_TINT = 'color-mix(in srgb, var(--success) 12%, transparent)';
/** The sign's column in a box: 8 px, the 16 px sign, 8 px. */
export const INDENT = 32;
export const RADIUS = 'var(--radius-chip)';

/**
 * The tint of a line lies behind it (`::before`), so a quote's bar, a list's column and a code block keep their own
 * boxes. `left` is where the tint starts from the line's own box.
 */
export const tint = (background: string, left: string) => ({
  content: '""',
  position: 'absolute',
  zIndex: '-1',
  top: '0',
  bottom: '0',
  left,
  right: '2px',
  background,
  pointerEvents: 'none',
});

export const changesTheme = EditorView.theme({
  // Words in a line.
  '.cm-change-del': { color: 'var(--danger)', textDecoration: 'line-through' },
  '.cm-change-del-apart': { marginRight: '0.25em' },
  '.cm-change-del *': { color: 'inherit' },
  '.cm-change-ins': { color: 'var(--success)', textDecoration: 'underline dotted', textUnderlineOffset: '4px' },
  '.cm-change-ins *': { color: 'inherit' },

  // A box: the sign, a label, the text.
  '.cm-change-block': { padding: '0 2px 0 var(--lp-edge, 6px)', cursor: 'default', whiteSpace: 'normal' },
  '.cm-change-box': {
    display: 'grid',
    gridTemplateColumns: '16px minmax(0, 1fr)',
    gap: '8px',
    padding: '6px 10px 8px 8px',
    marginBottom: '4px',
    borderRadius: RADIUS,
  },
  '.cm-change-box > svg': { marginTop: '4px' },
  '.cm-change-box-old': { background: OLD_TINT, color: 'var(--text-3)' },
  '.cm-change-box-old > svg': { color: 'var(--danger)' },
  '.cm-change-box-new': { background: NEW_TINT, color: 'var(--text-primary)' },
  '.cm-change-box-new > svg': { color: 'var(--success)' },
  '.cm-change-text > small': { display: 'block', fontSize: 'var(--fs-small)', lineHeight: '16px', fontWeight: '400', color: 'var(--text-4)' },
  // The new text follows as the editor's own lines, or as a drawn block.
  '.cm-change-box-open': { marginBottom: '0', paddingBottom: '0', borderBottomLeftRadius: '0', borderBottomRightRadius: '0' },
  '.cm-change-box-label': { paddingBottom: '6px' },

  // The old text, drawn.
  '.cm-change-body': { padding: '0', overflowWrap: 'break-word', overflowX: 'auto' },
  '.cm-change-plain': { whiteSpace: 'pre-wrap' },
  '.cm-change-block p, .cm-change-block blockquote, .cm-change-block pre, .cm-change-block ul, .cm-change-block ol, .cm-change-block h1, .cm-change-block h2, .cm-change-block h3, .cm-change-block h4, .cm-change-block h5, .cm-change-block h6':
    { margin: '0' },
  '.cm-change-block ul, .cm-change-block ol': { paddingLeft: '24px' },
  '.cm-change-block ul': { listStyle: 'disc' },
  '.cm-change-block ol': { listStyle: 'decimal' },
  '.cm-change-block blockquote': { paddingLeft: '16px', borderLeft: '2px solid color-mix(in srgb, var(--text-4) 55%, transparent)' },
  '.cm-change-block pre, .cm-change-block code': { fontFamily: 'var(--font-mono)', fontSize: '0.9em', whiteSpace: 'pre-wrap' },
  '.cm-change-block h1': { fontSize: '1.625em', lineHeight: '1.25', fontWeight: '600' },
  '.cm-change-block h2': { fontSize: '1.3125em', lineHeight: '1.3', fontWeight: '600' },
  '.cm-change-block h3': { fontSize: '1.125em', lineHeight: '1.3', fontWeight: '600' },
  '.cm-change-block h4, .cm-change-block h5, .cm-change-block h6': { fontSize: '1em', lineHeight: '1.3', fontWeight: '600' },
  '.cm-change-of-heading': { paddingTop: '20px' },

  // A removed block, tinted as wide as the text; the room under it is what the blank line gives the others.
  '.cm-change-gone': { background: OLD_TINT, color: 'var(--text-3)', marginBottom: '14px' },
  '.cm-change-of-item .cm-change-gone, .cm-change-of-table .cm-change-gone.cm-change-plain': { marginBottom: '4px' },

  // The lines of now.
  '.cm-line.cm-change-now, .cm-line.cm-change-added': { position: 'relative', isolation: 'isolate' },
  '.cm-line.cm-change-now': { '--lp-edge': `${INDENT + 6}px`, color: 'var(--text-primary)' },
  '.cm-line.cm-change-now:not(.lp-li):not(.lp-quote):not(.lp-code):not(.lp-callout)': { paddingLeft: `${INDENT + 6}px`, paddingRight: '12px' },
  '.cm-line.cm-change-now.lp-head.lp-head.lp-head': { paddingTop: '0', paddingBottom: '0' },
  '.cm-line.cm-change-now.cm-change-now-last.cm-change-now-last.cm-change-now-last': { paddingBottom: '12px' },
  '.cm-line.cm-change-now::before': tint(NEW_TINT, '6px'),
  '.cm-line.cm-change-now.cm-change-now-last::before': { bottom: '4px', borderBottomLeftRadius: RADIUS, borderBottomRightRadius: RADIUS },
  '.cm-line.cm-change-now.lp-quote::before': { left: `${-INDENT - 2}px` },
  // The quote's own bar is as long as its line, so the box ends with it.
  '.cm-line.cm-change-now.cm-change-now-last.lp-quote::before': { bottom: '0' },
  '.cm-line.cm-change-now.lp-code::before, .cm-line.cm-change-now.lp-callout::before': { left: `${-INDENT}px`, right: '0' },
  '.cm-line.cm-change-added::before': tint(NEW_TINT, 'var(--lp-edge, 6px)'),
  '.cm-line.cm-change-added.lp-quote::before': { left: '-2px' },
  '.cm-line.cm-change-added.lp-code::before, .cm-line.cm-change-added.lp-callout::before': { left: '0', right: '0' },

  // Inside a drawn table.
  '.lp-table .cm-change-row-added > *, .lp-table .cm-change-col-added': { background: NEW_TINT },
  '.lp-table .cm-change-row-gone > *, .lp-table .cm-change-col-gone': { background: OLD_TINT, color: 'var(--text-3)', cursor: 'default' },
  // A crowded table scrolls sideways; without a width of its own the box would shrink to one letter a line.
  '.lp-table .cm-change-cell .cm-change-box': { minWidth: '12em' },
  '.lp-table .cm-change-cell .cm-change-box:last-child': { marginBottom: '2px' },
  '.lp-table.cm-change-table-added table': { background: NEW_TINT },
  '.lp-table.cm-change-table-now': {
    borderLeft: '6px solid transparent',
    borderRight: '2px solid transparent',
    padding: `2px 10px 8px ${INDENT}px`,
    background: NEW_TINT,
    backgroundClip: 'padding-box',
    borderRadius: RADIUS,
  },

  // Beside the text.
  '.cm-changes-margin': { position: 'absolute', top: '0', left: '0', width: '0', height: '0', zIndex: '1' },
  '.cm-changes-margin > *': { position: 'absolute', top: '0', left: '0' },
  '.cm-changes-margin > [hidden]': { display: 'none' },
  '.cm-change-bar': { width: '3px', borderRadius: '2px', background: 'var(--review-ink, var(--text-4))', opacity: '0.8', pointerEvents: 'none' },
  '.cm-change-sign': { display: 'inline-flex', width: '16px', height: '16px' },
  '.lp-table .cm-change-sign': { marginRight: '4px', verticalAlign: '-3px' },
  '.cm-change-sign-plus': { color: 'var(--success)' },
  '.cm-change-sign-minus': { color: 'var(--danger)' },
  '.cm-change-undo': {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    height: '28px',
    padding: '0',
    border: '0',
    borderRadius: 'var(--radius-control)',
    background: 'transparent',
    color: 'var(--text-4)',
    cursor: 'pointer',
  },
  '.cm-change-undo:hover': { background: 'var(--hover-bg)', color: 'var(--text-primary)' },
  '.cm-change-undo:focus-visible': { outline: '2px solid var(--accent-ring)', outlineOffset: '-2px' },
});
