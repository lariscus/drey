// i18n: catalog
/**
 * The errands in the text: the name wears a tint, and beside the line stands the button that starts it (ADR-0176). The
 * button lies over the margin and takes no room, so nothing in the text moves for it.
 */
import type { Extension } from '@codemirror/state';
import type { DecorationSet, EditorView, ViewUpdate } from '@codemirror/view';
import type { DreyPluginApi, EditorSurfaceContext } from '../../../../shared/plugin-api/renderer';
import type { FoundErrand } from '../../../../shared/errands/find';
import { placeOf, type ErrandPlace } from '../../../../shared/errands/place';
import type { OpenErrands } from './open-errands.js';

/** The button's middle from the text's left edge (the approved picture), left of the bar of a changed place. */
const BUTTON_X = -46;
const BUTTON_PX = 24;
/** Between the buttons of two errands of one table, whose rows the editor draws as one block. */
const BUTTON_GAP_PX = 2;

interface Placed {
  readonly index: number;
  readonly left: number;
  readonly top: number;
}

export interface ErrandMarks {
  readonly extension: (context: EditorSurfaceContext) => unknown;
  /** Names, model or runs changed: every surface draws again. */
  redraw(): void;
}

const px = (value: string): number => Number.parseFloat(value) || 0;

export function createErrandMarks(api: Pick<DreyPluginApi, 'editor' | 'ui' | 'i18n'>, errands: OpenErrands, start: (place: ErrandPlace) => void): ErrandMarks {
  const live = new Set<{ redraw(): void }>();
  const extension = (context: EditorSurfaceContext): Extension => {
    const { Decoration, EditorView: View, ViewPlugin } = api.editor.cm.view;
    const { StateEffect } = api.editor.cm.state;
    const drawAgain = StateEffect.define<null>();
    const tint = Decoration.mark({ class: 'drey-errand-name' });

    class Marks {
      decorations: DecorationSet = Decoration.none;
      private found: readonly FoundErrand[] = [];
      private readonly dom = document.createElement('div');
      private buttons: HTMLButtonElement[] = [];

      constructor(private readonly view: EditorView) {
        this.dom.className = 'drey-errand-margin';
        // The caret stays where it is.
        this.dom.addEventListener('mousedown', (event) => event.preventDefault());
        this.dom.addEventListener('click', (event) => this.pressed(event));
        view.scrollDOM.append(this.dom);
        live.add(this);
        this.find();
      }

      redraw(): void {
        this.view.dispatch({ effects: drawAgain.of(null) });
      }

      update(update: ViewUpdate): void {
        const again = update.transactions.some((one) => one.effects.some((effect) => effect.is(drawAgain)));
        if (update.docChanged || again) {
          this.find();
        } else if (update.geometryChanged || update.viewportChanged || update.selectionSet || update.transactions.length > 0) {
          this.place();
        }
      }

      destroy(): void {
        live.delete(this);
        this.dom.remove();
      }

      private find(): void {
        const doc = errands.docAt(context.path(), context.vaultId());
        this.found = doc === null ? [] : errands.in(this.view.state.sliceDoc());
        this.decorations = Decoration.set(this.found.map(({ from, nameTo }) => tint.range(from, nameTo)));
        this.buttons = this.found.map((errand, index) => {
          const button = this.buttons[index] ?? this.button();
          const reason = doc === null ? null : errands.reason(doc, this.found, index);
          const title = reason === null ? api.i18n.t('assistant.errand.start') : api.i18n.t(reason);
          button.title = title;
          button.setAttribute('aria-label', `${title}: ${errand.words}`);
          button.setAttribute('aria-disabled', String(reason !== null));
          button.dataset['errand'] = String(index);
          return button;
        });
        this.dom.replaceChildren(...this.buttons);
        this.place();
      }

      private button(): HTMLButtonElement {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'drey-errand-start';
        button.append(api.ui.icon('play'));
        return button;
      }

      private pressed(event: Event): void {
        const button = event.target instanceof Element ? event.target.closest<HTMLButtonElement>('.drey-errand-start') : null;
        const doc = errands.docAt(context.path(), context.vaultId());
        if (button === null || button.getAttribute('aria-disabled') === 'true' || doc === null || doc.vaultId === null) {
          return;
        }
        start(placeOf({ vaultId: doc.vaultId, path: doc.path }, this.found, Number(button.dataset['errand'])));
      }

      private place(): void {
        if (this.found.length > 0) {
          this.view.requestMeasure({ key: this, read: () => this.measure(), write: (placed) => this.write(placed) });
        }
      }

      private measure(): readonly Placed[] {
        const { view } = this;
        const scroller = view.scrollDOM.getBoundingClientRect();
        const content = view.contentDOM.getBoundingClientRect();
        const style = getComputedStyle(view.contentDOM);
        const x = view.scrollDOM.scrollLeft - scroller.left - view.scrollDOM.clientLeft;
        const y = view.scrollDOM.scrollTop - scroller.top - view.scrollDOM.clientTop;
        const textLeft = content.left + x + px(style.paddingLeft) + (px(style.getPropertyValue('--lp-edge')) || 0);
        const left = Math.max(0, Math.round(textLeft + BUTTON_X));
        let free = 0;
        return this.found.flatMap(({ from }, index) => {
          if (from < view.viewport.from || from > view.viewport.to) {
            return [];
          }
          const block = view.lineBlockAt(from);
          // Inside a drawn table the text has no place of its own: the block's first line stands for it.
          const at = Array.isArray(block.type) || block.widget !== null ? null : view.coordsAtPos(from, 1);
          const middle = at === null ? view.documentTop + block.top + view.defaultLineHeight / 2 : (at.top + at.bottom) / 2;
          const top = Math.max(free, Math.round(middle + y - BUTTON_PX / 2));
          free = top + BUTTON_PX + BUTTON_GAP_PX;
          return [{ index, left, top }];
        });
      }

      private write(placed: readonly Placed[]): void {
        this.buttons.forEach((button, index) => {
          const at = placed.find((one) => one.index === index);
          button.hidden = at === undefined;
          if (at !== undefined) {
            button.style.transform = `translate(${at.left}px, ${at.top}px)`;
          }
        });
      }
    }

    return [ViewPlugin.fromClass(Marks, { decorations: (marks) => marks.decorations }), View.baseTheme(THEME)];
  };
  return { extension, redraw: () => [...live].forEach((marks) => marks.redraw()) };
}

const THEME = {
  // The tint reaches a little beyond the letters by a shadow, which takes no room.
  '.drey-errand-name, .drey-errand-name *': { color: 'var(--accent-fg)' },
  '.drey-errand-name': { background: 'var(--accent-surface)', boxShadow: '0 0 0 2px var(--accent-surface)', borderRadius: 'var(--radius-chip)' },
  '.drey-errand-margin': { position: 'absolute', top: '0', left: '0', width: '0', height: '0', zIndex: '3' },
  '.drey-errand-start': {
    position: 'absolute',
    top: '0',
    left: '0',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: `${BUTTON_PX}px`,
    height: `${BUTTON_PX}px`,
    padding: '0',
    border: 'none',
    borderRadius: 'var(--radius-control)',
    background: 'none',
    color: 'var(--accent-fg)',
    cursor: 'pointer',
  },
  '.drey-errand-start[hidden]': { display: 'none' },
  '.drey-errand-start:hover, .drey-errand-start:focus-visible': { background: 'var(--hover-bg-strong)' },
  '.drey-errand-start:active': { background: 'var(--press-bg)' },
  '.drey-errand-start[aria-disabled="true"]': { color: 'var(--text-4)', background: 'none', cursor: 'default' },
  // A finger needs more room than the picture shows; the sign stays as it is.
  '@media (pointer: coarse)': {
    '.drey-errand-start::after': { content: '""', position: 'absolute', inset: '-10px' },
  },
} as const;
