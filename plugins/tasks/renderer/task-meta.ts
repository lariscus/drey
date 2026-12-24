/**
 * Task-line metadata click-to-change (req-37; the completion is `task-completion.ts`): tokens on a line are
 * decorated as chips and a plain mouse click on one re-opens the picker —
 * the date popover (the host's drawn month grid, req-471)
 * or the glyph menu — replacing the token in place.
 *
 * Both pickers share one implementation: an anchor point in viewport
 * coordinates plus an `onCommit(value)` callback, so the editor (dispatch
 * over the token range) and the Tasks panel (write-back through the
 * panel's task routing) host the same popover.
 *
 * Built from the HOST's CodeMirror module instances only
 * (`api.editor.cm`, ADR-0044 rule 1); the @codemirror imports below are
 * type-only.
 */
import type { EditorState } from '@codemirror/state';
import type { Decoration, DecorationSet, EditorView } from '@codemirror/view';
import type { CodeMirrorModules, DatePickerOptions } from '../../../shared/plugin-api/renderer';
import {
  type TaskPriority,
  dueState,
  glyphOfPriority,
  isTaskLine,
  taskLineTokens,
} from '../shared/tasks.js';
import { fencedLineFlags } from '../../../shared/markdown/fences.js';
import { dayChanged } from './day-redraw.js';
import { priorityLabel, taskText } from './task-text.js';

type LineDoc = { lines: number; line(n: number): { text: string } };

/** The closing line of a document's frontmatter, 0 without one: read once per document. */
const closingLines = new WeakMap<LineDoc, number>();

/**
 * The rule of `shared/frontmatter-end.ts`, read line by line: this is asked per line of a large note, without building
 * the document's text.
 */
function closingLine(doc: LineDoc): number {
  let close = closingLines.get(doc);
  if (close === undefined) {
    close = 0;
    if (doc.line(1).text.replace(/\r$/, '') === '---') {
      for (let n = 2; n <= doc.lines && close === 0; n++) {
        close = /^---[ \t]*\r?$/.test(doc.line(n).text) ? n : 0;
      }
    }
    closingLines.set(doc, close);
  }
  return close;
}

/** True when `lineNumber` (1-based) sits above the closing line of a leading `---` frontmatter block. */
export function inFrontmatter(state: { doc: LineDoc }, lineNumber: number): boolean {
  return lineNumber >= 1 && lineNumber < closingLine(state.doc);
}

const fencedLines = new WeakMap<LineDoc, boolean[]>();

/** True when `lineNumber` (1-based) belongs to a fenced block; read once per document. */
export function inFence(state: { doc: LineDoc }, lineNumber: number): boolean {
  let flags = fencedLines.get(state.doc);
  if (flags === undefined) {
    const { doc } = state;
    flags = fencedLineFlags(Array.from({ length: doc.lines }, (_, index) => doc.line(index + 1).text));
    fencedLines.set(doc, flags);
  }
  return flags[lineNumber - 1] === true;
}

/**
 * Replaces the range with `token` ('' removes it, eating one adjacent
 * separator so no double gap stays behind) and hands focus back.
 */
export function applyTokenAt(view: EditorView, from: number, to: number, token: string | null): void {
  // Focus first: the badges are built at the dispatch, and a line reads raw only in a focused editor (D-298).
  view.focus();
  if (token === null) {
    let start = from;
    let end = to;
    const after = view.state.doc.sliceString(to, Math.min(to + 1, view.state.doc.length));
    if (after === ' ' || after === '\t') {
      end = to + 1;
    } else if (from > 0) {
      const before = view.state.doc.sliceString(from - 1, from);
      if (before === ' ' || before === '\t') {
        start = from - 1;
      }
    }
    view.dispatch({ changes: { from: start, to: end, insert: '' }, selection: { anchor: start } });
    return;
  }
  view.dispatch({ changes: { from, to, insert: token }, selection: { anchor: from + token.length } });
}

// -- the shared pickers (editor + panel) --------------------------------------

/** Viewport coordinates for a picker (top-left of the popover; `above`: the opener's top edge). */
interface PickerAnchor {
  left: number;
  top: number;
  above?: number;
}

/** An open picker's cleanup, or `null` while none is open. */
let openPicker: { cleanup: () => void } | null = null;

/** Removes an open picker, if any (focus handling is the caller's). */
function closePicker(): void {
  openPicker?.cleanup();
  openPicker = null;
}

/** View coords → anchor (null-safe; off-screen fallback when unmapped). */
export function anchorOf(coords: { left: number; top: number; bottom: number } | null): PickerAnchor {
  if (coords === null) {
    return { left: 100, top: 100 };
  }
  return { left: coords.left, top: coords.bottom, above: coords.top };
}

/** Positions the popover root inside the viewport. */
function placePicker(root: HTMLElement, anchor: PickerAnchor): void {
  root.style.position = 'fixed';
  root.style.left = `${Math.max(8, Math.min(anchor.left, window.innerWidth - 300))}px`;
  root.style.top = `${Math.max(8, Math.min(anchor.top + 6, window.innerHeight - 90))}px`;
}

/** Shared chrome: outside-click + Escape close, mount, focus the first field. */
function mountPicker(root: HTMLElement, anchor: PickerAnchor, focus: HTMLElement): () => void {
  const onDown = (event: MouseEvent): void => {
    if (!root.contains(event.target as Node)) {
      closePicker();
    }
  };
  const onKey = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      event.preventDefault();
      closePicker();
    }
  };
  document.addEventListener('mousedown', onDown, true);
  root.addEventListener('keydown', onKey);
  root.classList.add('tasks-picker');
  placePicker(root, anchor);
  document.body.appendChild(root);
  holdOverlay(root);
  openPicker = {
    cleanup: () => {
      document.removeEventListener('mousedown', onDown, true);
      root.remove();
    },
  };
  focus.focus();
  return closePicker;
}

/** `api.ui.holdOverlay`, installed at activation: a picker lies above a browser page. */
let holdOverlay: (element: HTMLElement) => () => void = () => () => undefined;

export function useOverlays(hold: (element: HTMLElement) => () => void): void {
  holdOverlay = hold;
}

/** The host's drawn date picker (SDK 1.85), installed at activation. */
let pickDate: ((options: DatePickerOptions) => () => void) | null = null;

/** Hands the plugin the host's date picker (`api.ui.pickDate`, req-471). */
export function useDatePicker(pick: (options: DatePickerOptions) => () => void): void {
  pickDate = pick;
}

/**
 * The due-date picker: the host's drawn month grid (req-471; Chromium's
 * native date input followed the OS language), opened on `current` (today
 * when null). A day commits it, *Clear* commits null, Escape closes untouched.
 */
export function openDuePicker(
  anchor: PickerAnchor,
  current: string | null,
  onCommit: (value: string | null) => void,
): void {
  closePicker();
  pickDate?.({ anchor, value: current, onCommit });
}

const PRIORITY_LEVELS: readonly TaskPriority[] = ['highest', 'high', 'low'];

/**
 * The priority picker: one button per glyph level plus "Normal" (removes
 * the token). Commits the chosen level (null for normal).
 */
export function openPriorityPicker(
  anchor: PickerAnchor,
  onCommit: (value: TaskPriority | null) => void,
): void {
  closePicker();
  const root = document.createElement('div');
  root.className = 'tasks-prio-picker';
  for (const level of PRIORITY_LEVELS) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = priorityLabel(level);
    button.addEventListener('click', () => {
      closePicker();
      onCommit(level);
    });
    root.appendChild(button);
  }
  const normal = document.createElement('button');
  normal.type = 'button';
  normal.className = 'normal';
  normal.textContent = taskText('tasks.priority.normal');
  normal.addEventListener('click', () => {
    closePicker();
    onCommit(null);
  });
  root.appendChild(normal);
  mountPicker(root, anchor, root.querySelector('button') ?? normal);
}

// -- the editor extension ------------------------------------------------------

/** Builds the token chip decorations for the whole document. */
function buildDecorations(
  cm: CodeMirrorModules,
  state: EditorState,
): DecorationSet {
  const builder = new cm.state.RangeSetBuilder<Decoration>();
  for (let n = 1; n <= state.doc.lines; n++) {
    const line = state.doc.line(n);
    if (!isTaskLine(line.text) || inFrontmatter(state, n) || inFence(state, n)) {
      continue;
    }
    for (const span of taskLineTokens(line.text)) {
      const cls =
        span.kind === 'due'
          ? `cm-task-due ${dueState(span.value)}`
          : `cm-task-prio prio-${span.value}`;
      builder.add(line.from + span.from, line.from + span.to, cm.view.Decoration.mark({ class: cls }));
    }
  }
  return builder.finish();
}

/**
 * The editor extension: the completion source on the host's markdown
 * language, the token chips as mark decorations, and the plain-click
 * handler that re-opens the matching picker on a token (the click's caret
 * move is prevented — keyboard navigation still reaches inside).
 */
export function taskMetaExtension(cm: CodeMirrorModules): unknown {
  const decorations = cm.state.StateField.define<DecorationSet>({
    create: (state) => buildDecorations(cm, state),
    update: (value, tr) =>
      tr.docChanged || tr.effects.some((effect) => effect.is(dayChanged(cm))) ? buildDecorations(cm, tr.state) : value,
    provide: (field) => cm.view.EditorView.decorations.from(field),
  });
  const clicks = cm.view.EditorView.domEventHandlers({
    mousedown: (event, view) => {
      const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
      if (pos === null) {
        return false;
      }
      const line = view.state.doc.lineAt(pos);
      for (const span of taskLineTokens(line.text)) {
        // A click ON the token's pixels opens its picker. The position
        // alone cannot decide this: the end boundary (`offset == span.to`)
        // is shared by the token's right half AND the empty space behind
        // it -- and a one-code-unit glyph would lose half its clicks to an
        // inclusive/exclusive end test. The token's screen width decides:
        // a click inside it opens; a click beside it (even the trailing
        // whitespace of a line-ending token) places the caret normally.
        const startCoords = view.coordsAtPos(line.from + span.from, -1);
        const endCoords = view.coordsAtPos(line.from + span.to, 1);
        if (startCoords === null || endCoords === null) {
          return false;
        }
        if (
          event.clientY < startCoords.top - 2 ||
          event.clientY > endCoords.bottom + 2 ||
          event.clientX < startCoords.left ||
          event.clientX >= endCoords.left + 1
        ) {
          continue;
        }
        event.preventDefault();
        const from = line.from + span.from;
        const to = line.from + span.to;
        const anchor = anchorOf(view.coordsAtPos(from));
        if (span.kind === 'due') {
          openDuePicker(anchor, span.value, (value) => applyTokenAt(view, from, to, value === null ? null : `📅 ${value}`));
        } else {
          openPriorityPicker(anchor, (value) => applyTokenAt(view, from, to, value === null ? null : glyphOfPriority(value)));
        }
        return true;
      }
      return false;
    },
  });
  return [decorations, clicks];
}
