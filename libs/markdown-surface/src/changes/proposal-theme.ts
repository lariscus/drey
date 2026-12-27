import { EditorView } from '@codemirror/view';
import { INDENT, NEW_TINT, OLD_TINT, RADIUS, tint } from './theme';

/** What the proposals add to the look of the changes (`theme.ts`), by the approved picture 03. */
export const proposalsTheme = EditorView.theme({
  '.cm-proposal-apart': { marginLeft: '0.25em' },
  '.cm-proposal-block': { userSelect: 'none' },

  // The note's own lines that would go: the red box, open at the top for its label.
  '.cm-line.cm-proposal-now': { position: 'relative', isolation: 'isolate', '--lp-edge': `${INDENT + 6}px`, color: 'var(--text-3)' },
  '.cm-line.cm-proposal-now:not(.lp-li):not(.lp-quote):not(.lp-code):not(.lp-callout)': { paddingLeft: `${INDENT + 6}px`, paddingRight: '12px' },
  '.cm-line.cm-proposal-now.lp-head.lp-head.lp-head': { paddingTop: '0', paddingBottom: '0' },
  '.cm-line.cm-proposal-now.cm-proposal-now-last.cm-proposal-now-last.cm-proposal-now-last': { paddingBottom: '12px' },
  '.cm-line.cm-proposal-now::before': tint(OLD_TINT, '6px'),
  '.cm-line.cm-proposal-now.cm-proposal-now-last::before': { bottom: '4px', borderBottomLeftRadius: RADIUS, borderBottomRightRadius: RADIUS },
  '.cm-line.cm-proposal-now.lp-quote::before': { left: `${-INDENT - 2}px` },
  '.cm-line.cm-proposal-now.cm-proposal-now-last.lp-quote::before': { bottom: '0' },
  '.cm-line.cm-proposal-now.lp-code::before, .cm-line.cm-proposal-now.lp-callout::before': { left: `${-INDENT}px`, right: '0' },

  // Why, and the buttons: beside each other, under each other where the room is small.
  '.cm-proposal-foot': {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: '8px 24px',
    padding: '4px 0 8px',
    cursor: 'default',
    whiteSpace: 'normal',
    userSelect: 'text',
  },
  '.cm-proposal-foot-in': { paddingLeft: `${INDENT}px` },
  '.cm-proposal-why': { flex: '1 1 190px', minWidth: '0', fontSize: 'var(--fs-text)', lineHeight: '20px', fontWeight: '400', color: 'var(--text-4)', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' },
  '.cm-proposal-notice': { color: 'var(--text-3)' },
  '.cm-proposal-buttons': { display: 'flex', flex: 'none', gap: '8px' },
  '.cm-proposal-btn': {
    display: 'inline-flex',
    alignItems: 'center',
    flex: 'none',
    gap: '6px',
    height: '28px',
    padding: '0 10px',
    border: '1px solid var(--border-strong)',
    borderRadius: 'var(--radius-control)',
    background: 'transparent',
    color: 'var(--text-primary)',
    fontFamily: 'var(--font-sans)',
    fontSize: 'var(--fs-text)',
    lineHeight: '20px',
    cursor: 'pointer',
  },
  '.cm-proposal-btn:hover': { background: 'var(--hover-bg)' },
  '.cm-proposal-btn:active': { background: 'var(--press-bg)' },
  '.cm-proposal-btn:focus-visible': { outline: '2px solid var(--accent-ring)', outlineOffset: '-2px' },
  '.cm-proposal-btn:disabled': { color: 'var(--text-4)', cursor: 'default', background: 'transparent' },
  '.cm-proposal-icon': { justifyContent: 'center', width: '28px', padding: '0', border: '0', color: 'var(--text-4)' },

  // A question under its passage.
  '.cm-question-mark, .lp-table .cm-question-row > *': { backgroundColor: 'var(--comment-highlight)' },
  '.cm-question-mark': { borderRadius: '2px' },
  '.cm-question': {
    margin: '8px 0 12px',
    padding: '8px 16px',
    border: '1px solid var(--border-strong)',
    borderRadius: 'var(--radius-card)',
    fontSize: 'var(--fs-text)',
    lineHeight: '20px',
    color: 'var(--text-primary)',
    whiteSpace: 'normal',
    userSelect: 'text',
  },
  '.cm-question-head': { display: 'flex', alignItems: 'flex-start', gap: '8px', padding: '4px 0 8px' },
  '.cm-question-head > svg': { flex: 'none', marginTop: '2px', color: 'var(--text-4)' },
  '.cm-question-text': { flex: '1', minWidth: '0', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' },
  '.cm-question-head .cm-proposal-icon': { margin: '-4px -8px -4px 0' },
  '.cm-question-answer': { display: 'flex', alignItems: 'center', gap: '16px', padding: '8px 0 8px 24px', position: 'relative' },
  '.cm-question-answer::before': { content: '""', position: 'absolute', top: '0', left: '0', right: '0', borderTop: '1px solid var(--border-strong)' },
  '.cm-question-answer > span': { flex: '1', minWidth: '0', fontSize: 'var(--fs-body)', lineHeight: '1.6', overflowWrap: 'anywhere' },

  // Inside a drawn table.
  '.lp-table .cm-proposal-row-gone > *, .lp-table .cm-proposal-col-gone': { background: OLD_TINT, color: 'var(--text-3)' },
  '.lp-table .cm-proposal-foot-row > td': { padding: '0', borderTop: '0' },
  '.lp-table .cm-proposal-foot-room': { width: '0', minWidth: '100%', padding: '4px 8px', boxSizing: 'border-box' },
  '.lp-table .cm-proposal-col': { background: NEW_TINT },
});
