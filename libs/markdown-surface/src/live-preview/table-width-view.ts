import { Facet, type Extension } from '@codemirror/state';
import { EditorView, ViewPlugin, type ViewUpdate } from '@codemirror/view';
import { tableFromOf } from './table-cell-dom';
import { tableWidth, toggleWideTable, wideTables, type TableWidth } from './table-width';
import { iconButton } from './widget-chrome';

/** The words of the width button, from the host's catalog. Without them there is no button. */
export interface TableWidthMessages {
  readonly wider: string;
  readonly textWidth: string;
  readonly fits: string;
  readonly noRoom: string;
}

export const tableWidthMessages = Facet.define<TableWidthMessages, TableWidthMessages | null>({
  combine: (values) => values[0] ?? null,
});

/**
 * Kept free between a wide table and the edge of what it may use: as much as the marks of a changed note need there
 * (`changes/margin.ts`), always, so that no table changes its width when they come or go.
 */
const MARGIN_PX = 28;

/** Tells, on the way up from the table, that its box is another: what stands beside it is placed anew. */
export const TABLE_WIDTH_EVENT = 'lp-table-width';

/** How far a table shown wider reaches beyond the text column. */
export function reachOf(widget: HTMLElement): { readonly left: number; readonly right: number } {
  const px = (margin: string): number => Math.max(0, -(parseFloat(margin) || 0));
  return { left: px(widget.style.marginLeft), right: px(widget.style.marginRight) };
}

const ICON = '<path d="M3 12h18"/><path d="m7 8-4 4 4 4"/><path d="m17 8 4 4-4 4"/>';

/**
 * The table widget's part: the width button in its hover tools, and the tools
 * held at the visible right edge while the table is scrolled sideways.
 */
export function addWidthButton(view: EditorView, widget: HTMLElement, tools: HTMLElement): void {
  widget.addEventListener('scroll', () => holdTools(widget, tools), { passive: true });
  const messages = view.state.facet(tableWidthMessages);
  if (messages === null) {
    return;
  }
  const button = iconButton('lp-width', messages.wider, ICON);
  button.setAttribute('aria-label', messages.wider);
  button.setAttribute('aria-pressed', 'false');
  button.addEventListener('click', (event) => {
    event.preventDefault();
    const start = tableFromOf(view, widget);
    if (start !== null && button.getAttribute('aria-disabled') !== 'true') {
      view.dispatch({ effects: toggleWideTable.of(start) });
    }
  });
  tools.appendChild(button);
}

function holdTools(widget: HTMLElement, tools: HTMLElement): void {
  tools.style.transform = widget.scrollLeft > 0 ? `translateX(${widget.scrollLeft}px)` : '';
}

interface Measured {
  readonly widget: HTMLElement;
  readonly button: HTMLElement;
  readonly pressed: boolean;
  readonly width: TableWidth;
}

/** The horizontal room of the editor: right of the gutter, left of the scrollbar and of an open comments lane. */
function roomOf(view: EditorView): { left: number; right: number } {
  const scroller = view.scrollDOM;
  const edge = scroller.getBoundingClientRect().left + scroller.clientLeft;
  const gutters = scroller.querySelector<HTMLElement>(':scope > .cm-gutters');
  const lane = scroller.querySelector<HTMLElement>(':scope > .cm-review-lane');
  const left = gutters === null || gutters.offsetWidth === 0 ? edge : gutters.getBoundingClientRect().right;
  let right = edge + scroller.clientWidth;
  if (lane !== null && lane.offsetWidth > 0) {
    right = Math.min(right, lane.getBoundingClientRect().left);
  }
  return { left: left + MARGIN_PX, right: right - MARGIN_PX };
}

/**
 * The width of the table with no cell wrapped. The probe is undone in the same
 * step, so nothing of it is ever painted and no layout depends on the last one.
 */
function needOf(widget: HTMLElement): number {
  const table = widget.querySelector('table');
  if (table === null) {
    return 0;
  }
  const before = table.style.width;
  table.style.width = 'max-content';
  const width = table.getBoundingClientRect().width;
  table.style.width = before;
  const style = getComputedStyle(widget);
  const around = [style.paddingLeft, style.paddingRight, style.borderLeftWidth, style.borderRightWidth];
  return Math.ceil(around.reduce((sum, value) => sum + (parseFloat(value) || 0), width));
}

function measure(view: EditorView): Measured[] {
  const widgets = view.contentDOM.querySelectorAll<HTMLElement>('.lp-table');
  if (widgets.length === 0) {
    return [];
  }
  const content = view.contentDOM.getBoundingClientRect();
  const style = getComputedStyle(view.contentDOM);
  const box = { left: content.left + parseFloat(style.paddingLeft), right: content.right - parseFloat(style.paddingRight) };
  const room = roomOf(view);
  const wide = view.state.field(wideTables, false);
  const measured: Measured[] = [];
  for (const widget of widgets) {
    const button = widget.querySelector<HTMLElement>('.lp-width');
    const start = button === null ? null : tableFromOf(view, widget);
    if (button !== null && start !== null) {
      const width = tableWidth({ box, column: content.width, room, need: needOf(widget) });
      measured.push({ widget, button, pressed: wide?.has(start) === true, width });
    }
  }
  return measured;
}

/** Writes one table's margins and button; whether its box changed. */
function apply({ widget, button, pressed, width }: Measured, messages: TableWidthMessages): boolean {
  const idle = width.state !== 'wide';
  const margin = (px: number): string => (pressed && px > 0 ? `${-px}px` : '');
  const left = margin(width.left);
  const right = margin(width.right);
  const changed = widget.style.marginLeft !== left || widget.style.marginRight !== right;
  if (changed) {
    widget.style.marginLeft = left;
    widget.style.marginRight = right;
    widget.dispatchEvent(new Event(TABLE_WIDTH_EVENT, { bubbles: true }));
  }
  const reason = width.state === 'fits' ? messages.fits : messages.noRoom;
  button.title = idle ? reason : pressed ? messages.textWidth : messages.wider;
  button.setAttribute('aria-label', pressed ? messages.textWidth : messages.wider);
  button.setAttribute('aria-pressed', String(pressed));
  button.setAttribute('aria-disabled', String(idle));
  const tools = button.parentElement;
  if (changed && tools !== null) {
    // The shift of the old width would keep the old scroll range alive.
    tools.style.transform = '';
    holdTools(widget, tools);
  }
  return changed;
}

/** Sizes the rendered tables inside CodeMirror's own measure cycle. */
const widthPlugin = ViewPlugin.fromClass(
  class {
    constructor(private readonly view: EditorView) {
      this.schedule();
    }

    update(update: ViewUpdate): void {
      const toggled = update.startState.field(wideTables, false) !== update.state.field(wideTables, false);
      // A table drawn anew (the changes of the note shown another way) has no width yet.
      const drawn = update.transactions.some((tr) => tr.effects.length > 0);
      if (toggled || drawn || update.docChanged || update.geometryChanged || update.viewportChanged) {
        this.schedule();
      }
    }

    private schedule(): void {
      this.view.requestMeasure({
        key: this,
        read: measure,
        write: (measured: Measured[], view) => {
          const messages = view.state.facet(tableWidthMessages);
          if (messages === null) {
            return;
          }
          let changed = false;
          for (const one of measured) {
            changed = apply(one, messages) || changed;
          }
          if (changed) {
            view.requestMeasure(); // the table's height follows its width
          }
        },
      });
    }
  },
);

export const tableWidthControl: Extension = [wideTables, widthPlugin];
