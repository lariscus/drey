import type { Completion, CompletionContext, CompletionResult } from '@codemirror/autocomplete';
import { EditorSelection } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { inCompletableText, markdownContextAt } from '@markdown-surface/markdown-context';
import { applyAction, ToolbarAction } from '@markdown-surface/toolbar-commands';
import { SLASH_SECTION_TEMPLATES } from '../../../shared/slash-sections';

/**
 * The `/` selection dialog: typing a `/` at a line start or after whitespace
 * opens CodeMirror's completion popup with the formatting toolbar's block
 * commands (plus the two keyboard-only extras, code block and divider).
 * Picking an entry removes the typed slash and applies the same pure
 * reducer the toolbar uses (`toolbar-commands.ts`) -- one code path, two
 * entries.
 *
 * Since milestone 43 the popup is sectioned: **Templates** first -- the
 * built-in **Entry** block (the configurable entry format; it
 * replaced the "Add entry" drawer) plus whatever the templates plugin
 * contributes through its own source -- then **Formatting**. The selected
 * template shows a preview card beside the list (`info`).
 *
 * The extended-dialect inserts (M72, ADR-0070) ride along as regular
 * formatting commands, plus **Emoji**, which hands its range to the
 * `:emoji:` picker instead of inserting text, and **Clear formatting**,
 * the eraser (outermost inline wrap at the caret first; a selection
 * wipes everything it overlaps).
 *
 * **Formatting toolbar** closes the Formatting section (req-728): the
 * strip is off unless pinned, and `/` is one of its doors. The one entry
 * that changes no text -- it cuts the typed command and turns the pref.
 * A surface hands it in only where its strip follows the pref (the pane
 * editor's), `SlashSourceOptions.formattingToolbar`.
 *
 * Silent inside code, frontmatter, links and raw HTML (the shared
 * Markdown-context gate) and after a non-space character, so URLs, paths,
 * `and/or` and dates never trigger it.
 */
interface SlashCommand {
  label: string;
  action: ToolbarAction;
}

/** The section below the shared one of the templates. */
export const SLASH_SECTION_FORMATTING = { name: 'Formatting', rank: 1 } as const;

/** What the surface hands the source so it can offer the built-in Entry block. */
export interface SlashSourceOptions {
  /** The entry block as it would be inserted right now (heading with the time). */
  entryText?: () => string;
  /** Opens the `:emoji:` picker over the typed `/emoji` range (no reducer --
   *  the picker service owns the insert, ADR-0070). */
  openEmojiPicker?: (view: EditorView, from: number, to: number) => void;
  /** The formatting eraser: runs after the typed `/clear` is cut out (a
   *  tree command, not a reducer -- "outermost" needs the syntax tree). */
  clearFormatting?: (view: EditorView) => void;
  /** `/` → *Formatting toolbar* (req-728): the one entry that changes no text. */
  formattingToolbar?: SlashFormattingToolbar;
}

/**
 * The slash menu's door to the note editor's formatting strip (req-728): with the strip off by default,
 * `/` offers to pin it into the meta bar, and to release it while it is pinned. Only a surface whose strip
 * follows the preference hands it in -- the pane editor's, not a composer's or a plugin view's.
 */
export interface SlashFormattingToolbar {
  /** Whether the strip is pinned now; the detail line says which way the entry turns. */
  readonly pinned: () => boolean;
  readonly label: string;
  readonly pinDetail: string;
  readonly unpinDetail: string;
  readonly toggle: () => void;
}

/**
 * The preview card beside the list: a small caption, the snippet as
 * plain text, and the key hint. Styled globally (`src/styles.css`,
 * `.slash-preview*`) so the templates plugin's cards look identical.
 */
export function slashPreviewCard(title: string, snippet: string): HTMLElement {
  const card = document.createElement('div');
  card.className = 'slash-preview';
  const head = document.createElement('div');
  head.className = 'slash-preview-head';
  head.textContent = `Preview · ${title}`;
  const body = document.createElement('pre');
  body.className = 'slash-preview-body';
  body.textContent = snippet;
  const foot = document.createElement('div');
  foot.className = 'slash-preview-foot';
  foot.textContent = 'Enter to insert';
  card.append(head, body, foot);
  return card;
}

/**
 * Replaces the typed `/query` by `text` as one change, the caret at the
 * end of the snippet's first line (for the Entry block: right after the
 * time, where the topic goes).
 */
export function insertSlashSnippet(view: EditorView, text: string, from: number, to: number): void {
  const firstLine = text.indexOf('\n');
  const caret = from + (firstLine === -1 ? text.length : firstLine);
  view.dispatch({
    changes: { from, to, insert: text },
    selection: EditorSelection.cursor(caret),
    scrollIntoView: true,
    userEvent: 'input.slashCommand',
  });
}

export const SLASH_COMMANDS: readonly SlashCommand[] = [
  { label: 'Heading 1', action: { kind: 'heading', level: 1 } },
  { label: 'Heading 2', action: { kind: 'heading', level: 2 } },
  { label: 'Heading 3', action: { kind: 'heading', level: 3 } },
  { label: 'Bullet list', action: { kind: 'list', style: 'bullet' } },
  { label: 'Numbered list', action: { kind: 'list', style: 'ordered' } },
  { label: 'Task list', action: { kind: 'list', style: 'task' } },
  { label: 'Blockquote', action: { kind: 'quote' } },
  { label: 'Code block', action: { kind: 'fence' } },
  { label: 'Table', action: { kind: 'table', rows: 3, cols: 2 } },
  { label: 'Divider', action: { kind: 'divider' } },
  { label: 'Link', action: { kind: 'link' } },
  // The extended dialect's inserts (M72, ADR-0070) -- same reducer as the
  // toolbar / context-menu rows. `/emoji` is special-cased in `slashResult`.
  { label: 'Highlight', action: { kind: 'highlight' } },
  { label: 'Subscript', action: { kind: 'subscript' } },
  { label: 'Superscript', action: { kind: 'superscript' } },
  { label: 'Inline math', action: { kind: 'mathInline' } },
  { label: 'Math block', action: { kind: 'mathBlock' } },
  { label: 'Callout', action: { kind: 'callout', variant: 'note' } },
  { label: 'Footnote', action: { kind: 'footnote' } },
];

/**
 * Applies a picked command: cut the typed `/query` out first, run the
 * reducer on the resulting text with the caret where the slash was, then
 * land the whole thing as ONE document replace (one undo step).
 */
function applySlash(
  view: EditorView,
  action: ToolbarAction,
  from: number,
  to: number,
): void {
  const original = view.state.doc.toString();
  const without = original.slice(0, from) + original.slice(to);
  const caret = Math.min(from, without.length);
  const edit = applyAction(without, caret, caret, action);
  const next = without.slice(0, edit.from) + edit.insert + without.slice(edit.to);
  view.dispatch({
    changes: { from: 0, to: original.length, insert: next },
    selection: EditorSelection.range(edit.selFrom, edit.selTo),
    userEvent: 'input.slashCommand',
  });
}

/**
 * The source with the built-in Entry block wired in (`MarkdownSurface`
 * passes the composer over the active entry pattern).
 */
export function makeSlashCommandSource(
  opts: SlashSourceOptions = {},
): (context: CompletionContext) => CompletionResult | null {
  return (context) => slashResult(context, opts);
}

function slashResult(context: CompletionContext, opts: SlashSourceOptions): CompletionResult | null {
  const token = context.matchBefore(/\/[\w-]*/);
  if (!token) {
    return null;
  }
  // Only at a line start or after whitespace -- `https://`, `and/or`,
  // `2026/10` and paths must not open the dialog.
  if (token.from > 0 && !/\s/.test(context.state.sliceDoc(token.from - 1, token.from))) {
    return null;
  }
  if (!inCompletableText(markdownContextAt(context.state, context.pos))) {
    return null;
  }

  const query = token.text.slice(1).toLowerCase();
  const matches = SLASH_COMMANDS.filter((cmd) => cmd.label.toLowerCase().startsWith(query));
  const options: Completion[] = [];
  const entryText = opts.entryText;
  if (entryText !== undefined && 'entry'.startsWith(query)) {
    options.push({
      label: 'Entry',
      detail: 'Time, topic, tags',
      type: 'slash',
      section: SLASH_SECTION_TEMPLATES,
      info: () => slashPreviewCard('Entry', entryText()),
      apply: (view, _completion, from, to) => insertSlashSnippet(view, entryText(), from, to),
    });
  }
  if (opts.openEmojiPicker !== undefined && 'emoji'.startsWith(query)) {
    options.push({
      label: 'Emoji',
      detail: 'Pick from the shortcode list',
      type: 'slash',
      section: SLASH_SECTION_FORMATTING,
      apply: (view, _completion, from, to) => opts.openEmojiPicker!(view, from, to),
    });
  }
  if (opts.clearFormatting !== undefined && 'clear formatting'.startsWith(query)) {
    options.push({
      label: 'Clear formatting',
      detail: 'Erase at the caret, outermost first',
      type: 'slash',
      section: SLASH_SECTION_FORMATTING,
      apply: (view, _completion, from, to) => {
        // Cut the typed command first, then stroke at the resulting caret.
        view.dispatch({ changes: { from, to }, selection: { anchor: from } });
        opts.clearFormatting!(view);
      },
    });
  }
  for (const cmd of matches) {
    options.push({
      label: cmd.label,
      type: 'slash',
      section: SLASH_SECTION_FORMATTING,
      apply: (view, _completion, from, to) => applySlash(view, cmd.action, from, to),
    });
  }
  // Last of the section, as in the … menu: the typed command goes, then the strip turns.
  const toolbar = opts.formattingToolbar;
  if (toolbar !== undefined && toolbar.label.toLowerCase().startsWith(query)) {
    options.push({
      label: toolbar.label,
      detail: toolbar.pinned() ? toolbar.unpinDetail : toolbar.pinDetail,
      type: 'slash',
      section: SLASH_SECTION_FORMATTING,
      apply: (view, _completion, from, to) => {
        view.dispatch({ changes: { from, to }, selection: { anchor: from } });
        toolbar.toggle();
      },
    });
  }
  if (options.length === 0) {
    return null;
  }
  // `filter: false` -- CodeMirror would fuzzy-match the labels against the
  // query text (`/`, `/head`), and no label contains a slash, so every
  // option would be dropped and the popup would never open. The list is
  // already narrowed by the startsWith check above. No `validFor` either:
  // with filtering off, a cached result would keep showing all commands
  // while typing on -- the source re-runs per keystroke instead.
  return { from: token.from, options, filter: false };
}
