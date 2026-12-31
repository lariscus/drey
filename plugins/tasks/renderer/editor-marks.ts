/**
 * The marks of a task line in the editor. In Live Preview and in the reading view they are drawn as the badges of the
 * list; where the Markdown is shown as written (Source mode, a code tab, the line the caret is on) they are coloured.
 * A click on either opens the picker. Built from the host's CodeMirror modules (ADR-0044); the imports are types.
 */
import type { Range, Text } from '@codemirror/state';
import type { Decoration, DecorationSet, EditorView } from '@codemirror/view';
import { onDayChange } from '../../../shared/day-change.js';
import { fencedLineFlags } from '../../../shared/markdown/fences.js';
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import { marksOf, markText, type Mark, type MarkChange, type PlacedMark } from '../shared/task-line.js';
import { el } from './dom.js';
import { anchorBelow, drawMark, markClass, markName, openPicker } from './marks.js';

const quiet = new WeakMap<Text, readonly boolean[]>();

/** For each line whether it is no place for tasks: in a fenced block, or in the frontmatter above its closing line. */
export function quietLines(doc: Text): readonly boolean[] {
  let flags = quiet.get(doc);
  if (flags === undefined) {
    const lines = doc.toJSON();
    const close = /^---\r?$/.test(lines[0]!)
      ? lines.findIndex((text, at) => at > 0 && /^---[ \t]*\r?$/.test(text))
      : -1;
    flags = fencedLineFlags(lines).map((fenced, at) => fenced || at < close);
    quiet.set(doc, flags);
  }
  return flags;
}

/** Writes `text` in place of a range, with the caret behind it. */
export function writeAt(view: EditorView, from: number, to: number, text: string): void {
  // The focus first: the marks are drawn at the dispatch, and a line shows as written only in a focused editor.
  view.focus();
  view.dispatch({ changes: { from, to, insert: text }, selection: { anchor: from + text.length } });
}

/**
 * Opens the picker of a mark in a text. A mark that is taken off takes the gap behind it along, else the one before it.
 */
function changeMark(
  api: DreyPluginApi,
  view: EditorView,
  at: Parameters<typeof anchorBelow>[0],
  mark: PlacedMark,
): void {
  const { from, to } = mark;
  openPicker(api, anchorBelow(at), mark, (change) => {
    const text = markText(change);
    const { doc } = view.state;
    const after = text === null && /[ \t]/.test(doc.sliceString(to, to + 1));
    const before = text === null && !after && /[ \t]/.test(doc.sliceString(Math.max(0, from - 1), from));
    writeAt(view, before ? from - 1 : from, after ? to + 1 : to, text ?? '');
  });
}

const moved = (mark: PlacedMark, by: number): PlacedMark => ({ ...mark, from: mark.from + by, to: mark.to + by });

/** The class of the badges; it extends one of the host's, so it is made at the start. */
function badgeClass(api: DreyPluginApi) {
  return class Badge extends api.editor.cm.view.WidgetType {
    /** Beside the mark its colour and its text, which another day changes. */
    private readonly shows: string;

    constructor(private readonly mark: Mark) {
      super();
      this.shows = `${markText(mark)} ${markClass(mark)} ${markName(api, mark)}`;
    }

    override eq(other: Badge): boolean {
      return this.shows === other.shows;
    }

    override toDOM(view: EditorView): HTMLElement {
      const badge = drawMark(
        api,
        el('span', `task-badge ${this.mark.kind === 'priority' ? 'priority' : `${this.mark.kind} ${markClass(this.mark)}`}`),
        this.mark,
      );
      badge.addEventListener('mousedown', (event) => {
        event.preventDefault();
        // An equal badge is kept while the text moves, so its place is asked at the click.
        const pos = view.posAtDOM(badge);
        const line = view.state.doc.lineAt(pos);
        const mark = marksOf(line.text).find(({ from }) => line.from + from === pos);
        if (mark !== undefined && !view.state.readOnly) {
          changeMark(api, view, badge.getBoundingClientRect(), moved(mark, line.from));
        }
      });
      return badge;
    }

    override ignoreEvent(): boolean {
      return true;
    }
  };
}

function drawnMarks(api: DreyPluginApi): unknown {
  const { Decoration: Deco, EditorView: View, ViewPlugin } = api.editor.cm.view;
  const Badge = badgeClass(api);

  const draw = (view: EditorView): DecorationSet => {
    const { doc, selection } = view.state;
    const surface = view.state
      .facet(View.editorAttributes)
      .flatMap((attributes) => (typeof attributes === 'function' ? [] : (attributes['class'] ?? '').split(/\s+/)));
    const written = surface.includes('cm-source') || surface.includes('cm-code');
    const caretShows = view.hasFocus && !surface.includes('cm-view');
    const drawn: Range<Decoration>[] = [];
    let pos = 0;
    // A long line can lie in several of the ranges.
    for (const { from: start, to: end } of view.visibleRanges) {
      for (pos = Math.max(pos, start); pos <= end;) {
        const line = doc.lineAt(pos);
        pos = line.to + 1;
        const marks = marksOf(line.text);
        if (marks.length === 0 || quietLines(doc)[line.number - 1]) {
          continue;
        }
        const asWritten =
          written || (caretShows && selection.ranges.some(({ from, to }) => from <= line.to && to >= line.from));
        for (const mark of marks) {
          const chip = `${mark.kind === 'priority' ? 'cm-task-prio' : 'cm-task-due'} ${markClass(mark)}`;
          drawn.push(
            (asWritten ? Deco.mark({ class: chip }) : Deco.replace({ widget: new Badge(mark) })).range(
              line.from + mark.from,
              line.from + mark.to,
            ),
          );
        }
      }
    }
    return Deco.set(drawn);
  };

  return ViewPlugin.define(
    (view) => ({
      drawn: draw(view),
      update(): void {
        this.drawn = draw(view);
      },
      destroy: onDayChange(() => view.dispatch({})),
    }),
    { decorations: ({ drawn }) => drawn },
  );
}

/** Opens the picker of a mark that is shown as written. */
function pressedMarks(api: DreyPluginApi): unknown {
  return api.editor.cm.view.EditorView.domEventHandlers({
    mousedown: (event, view) => {
      const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
      if (pos === null) {
        return false;
      }
      const line = view.state.doc.lineAt(pos);
      const mark = marksOf(line.text)
        .map((found) => moved(found, line.from))
        .find((found) => isOn(view, found, event));
      if (mark === undefined) {
        return false;
      }
      event.preventDefault();
      changeMark(api, view, view.coordsAtPos(mark.from), mark);
      return true;
    },
  });
}

export const taskMarksExtension = (api: DreyPluginApi): unknown => [drawnMarks(api), pressedMarks(api)];

/**
 * Whether a press is on the pixels of a mark. The position in the text cannot tell: it is the same for the mark's right
 * half and the empty space behind it.
 */
function isOn(view: EditorView, { from, to }: PlacedMark, { clientX, clientY }: MouseEvent): boolean {
  const [start, end] = [view.coordsAtPos(from, -1), view.coordsAtPos(to, 1)];
  return (
    start !== null &&
    end !== null &&
    clientY >= start.top - 2 &&
    clientY <= end.bottom + 2 &&
    clientX >= start.left &&
    clientX < end.left + 1
  );
}
