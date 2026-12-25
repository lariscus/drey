/**
 * The marker strip (req-654, board req-654 1): a thin strip over the right
 * edge of the editor with one tick per open change — inserted, deleted or
 * both — and per open comment, the visible part of the document shaded with
 * the quiet fill; a click on a tick jumps there. req-831: one quiet ink for
 * every tick, no role colours (the concept of req-776, D7). Drawn only while
 * some open change is tracked.
 */
import { EditorView, ViewPlugin, ViewUpdate } from '@codemirror/view';
import { STRIP_PX } from './review-lane';
import type { ReviewMark } from './review-marks';

/** The role of a tick: what the change does, or a comment. */
export type TickRole = 'add' | 'del' | 'mod' | 'comment';

export function tickRole(mark: ReviewMark): TickRole {
  if (mark.kind === 'comment') {
    return 'comment';
  }
  const adds = (mark.proposed ?? '') !== '';
  if (mark.insert === true || mark.to === mark.from) {
    return 'add';
  }
  return adds ? 'mod' : 'del';
}

interface Measured {
  readonly ticks: readonly { id: string; role: TickRole; top: number }[];
  readonly view: { top: number; height: number };
}

export interface ReviewRulerConfig {
  /** The marks as they are now (the field's value). */
  marks(view: EditorView): readonly ReviewMark[];
  /** A tick was clicked. */
  onActivate(id: string): void;
}

const TICK_HEIGHT = 4;

/** The strip as a view plugin over the editor's own DOM. */
export function reviewRuler(config: ReviewRulerConfig) {
  return ViewPlugin.fromClass(
    class {
      private readonly strip: HTMLElement;
      private shown = '';

      constructor(private readonly view: EditorView) {
        this.strip = document.createElement('div');
        this.strip.className = 'cm-review-ruler';
        this.strip.setAttribute('aria-hidden', 'true');
        this.strip.addEventListener('mousedown', (event) => this.onClick(event));
        view.dom.append(this.strip);
        this.makeRoom();
        this.schedule();
      }

      update(update: ViewUpdate): void {
        this.makeRoom();
        if (update.docChanged || update.geometryChanged || update.viewportChanged || update.transactions.length > 0) {
          this.schedule();
        }
      }

      destroy(): void {
        this.strip.remove();
        this.view.scrollDOM.style.marginRight = '';
      }

      schedule(): void {
        this.view.requestMeasure({
          key: this,
          read: (view) => this.measure(view),
          write: (measured) => this.draw(measured),
        });
      }

      /** With the marks themselves, not once they are measured: a frame later the text would wrap a second time. */
      private makeRoom(): void {
        const room = this.tracked(this.view).length > 0 ? `${STRIP_PX}px` : '';
        if (this.view.scrollDOM.style.marginRight !== room) {
          this.view.scrollDOM.style.marginRight = room;
        }
      }

      private tracked(view: EditorView): readonly ReviewMark[] {
        return config.marks(view).filter((m) => m.tracked === true && m.settled !== true);
      }

      private measure(view: EditorView): Measured | null {
        const marks = this.tracked(view);
        if (marks.length === 0) {
          return null;
        }
        const scroller = view.scrollDOM;
        const total = Math.max(1, scroller.scrollHeight);
        const height = scroller.clientHeight;
        const scale = height / total;
        const top = view.documentTop - scroller.getBoundingClientRect().top + scroller.scrollTop;
        const ticks = marks.map((mark) => {
          const y = view.lineBlockAt(Math.min(mark.from, view.state.doc.length)).top + top;
          return { id: mark.id, role: tickRole(mark), top: Math.min(height - TICK_HEIGHT, Math.max(0, Math.round(y * scale))) };
        });
        return { ticks, view: { top: Math.round(scroller.scrollTop * scale), height: Math.max(8, Math.round(height * scale)) } };
      }

      private draw(measured: Measured | null): void {
        const key = measured === null ? '' : JSON.stringify(measured);
        if (key === this.shown) {
          return;
        }
        this.shown = key;
        // Inline, not a class on the editor: CodeMirror owns that element's class attribute.
        this.strip.style.display = measured === null ? 'none' : 'block';
        this.strip.textContent = '';
        if (measured === null) {
          return;
        }
        const visible = document.createElement('i');
        visible.className = 'cm-review-ruler-view';
        visible.style.top = `${measured.view.top}px`;
        visible.style.height = `${measured.view.height}px`;
        this.strip.append(visible);
        for (const tick of measured.ticks) {
          const node = document.createElement('i');
          node.className = `cm-review-tick cm-review-tick-${tick.role}`;
          node.style.top = `${tick.top}px`;
          node.dataset['reviewTick'] = tick.id;
          this.strip.append(node);
        }
      }

      private onClick(event: MouseEvent): void {
        event.preventDefault();
        const id = (event.target as HTMLElement | null)?.dataset['reviewTick'];
        const view = this.view;
        if (id !== undefined) {
          const mark = config.marks(view).find((m) => m.id === id);
          config.onActivate(id);
          if (mark !== undefined) {
            view.dispatch({ effects: EditorView.scrollIntoView(mark.from, { y: 'center' }) });
          }
          return;
        }
        const rect = this.strip.getBoundingClientRect();
        const ratio = (event.clientY - rect.top) / Math.max(1, rect.height);
        view.scrollDOM.scrollTop = ratio * view.scrollDOM.scrollHeight - view.scrollDOM.clientHeight / 2;
      }
    },
    {
      eventHandlers: {
        scroll() {
          this.schedule();
        },
      },
    },
  );
}

export const reviewRulerTheme = EditorView.baseTheme({
  '.cm-review-ruler': {
    position: 'absolute',
    top: '0',
    right: '0',
    bottom: '0',
    width: `${STRIP_PX}px`,
    display: 'none',
    background: 'var(--bg-editor, transparent)',
    borderLeft: '1px solid var(--border, transparent)',
    zIndex: '3',
  },
  '.cm-review-ruler i': { position: 'absolute', right: '2px', width: '6px', height: `${TICK_HEIGHT}px`, borderRadius: '1px', cursor: 'pointer' },
  '.cm-review-ruler i.cm-review-ruler-view': { left: '1px', right: '1px', width: 'auto', background: 'var(--fill, rgba(127,127,127,0.18))', borderRadius: '2px', cursor: 'default' },
  // req-831 (D7): one ink in the marker strip — what a change does is said in its card, not by colour here.
  '.cm-review-tick-add, .cm-review-tick-del, .cm-review-tick-mod, .cm-review-tick-comment': { background: 'var(--review-ink, var(--text-4, #9fa3aa))' },
});
