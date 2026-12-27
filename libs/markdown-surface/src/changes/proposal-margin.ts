import type { Extension } from '@codemirror/state';
import { type EditorView, ViewPlugin, type ViewUpdate } from '@codemirror/view';
import type { TextSpan } from '../../../../shared/change-blocks';
import { TABLE_WIDTH_EVENT } from '../live-preview/table-width-view';
import { drawnTables, extentAt, extentOf, reachAt, textEdges } from './extents';
import { BAR_INSET_PX, BAR_X } from './margin';
import { PROPOSAL } from './proposal-foot';
import { proposalsIn } from './proposal-state';

/**
 * The bar beside each proposal, from its first line through its reason and buttons, and beside a question's passage.
 * Places that stand apart have a bar each. It lies over the scroller like the marks of the changes and takes no room.
 */

/** Two parts of a proposal with no more than this between them stand under each other. */
const JOINED_PX = 20;

interface Bar {
  readonly id: string;
  readonly top: number;
  readonly bottom: number;
  readonly left: number;
}

function barsOf(view: EditorView): readonly Bar[] {
  const shown = proposalsIn(view.state);
  if (shown === null) {
    return [];
  }
  const drawn = new Map<string, { top: number; bottom: number }[]>();
  for (const element of view.contentDOM.querySelectorAll<HTMLElement>(`[${PROPOSAL}]`)) {
    if (element.querySelector('.cm-question') !== null) {
      continue;
    }
    const { top, bottom } = extentOf(element);
    for (const id of element.getAttribute(PROPOSAL)!.split(' ')) {
      const runs = drawn.get(id) ?? [];
      const near = runs.find((run) => top <= run.bottom + JOINED_PX && bottom >= run.top - JOINED_PX);
      if (near === undefined) {
        runs.push({ top, bottom });
      } else {
        near.top = Math.min(near.top, top);
        near.bottom = Math.max(near.bottom, bottom);
      }
      drawn.set(id, runs);
    }
  }
  const { y, textLeft } = textEdges(view);
  const tables = drawnTables(view);
  const barsAt = (id: string, span: TextSpan): readonly Bar[] => {
    const at = drawn.get(id) ?? [extentAt(view, { shown: span, change: 'changed' })].filter((one) => one !== null);
    const left = Math.round(textLeft - reachAt(view, { shown: span }, tables).left);
    return at.map((run) => ({ id, top: Math.round(run.top + y), bottom: Math.round(run.bottom + y), left }));
  };
  return [...shown.proposals.flatMap(({ id, places }) => (places[0] === undefined ? [] : barsAt(id, places[0].shown))), ...shown.questions.flatMap((question) => barsAt(question.id, question))];
}

class ProposalsMargin {
  private readonly dom = document.createElement('div');

  constructor(private readonly view: EditorView) {
    this.dom.className = 'cm-changes-margin';
    this.dom.setAttribute('aria-hidden', 'true');
    view.contentDOM.addEventListener(TABLE_WIDTH_EVENT, this.schedule);
    view.scrollDOM.append(this.dom);
    this.schedule();
  }

  update(update: ViewUpdate): void {
    if (update.docChanged || update.geometryChanged || update.viewportChanged || update.transactions.length > 0) {
      this.schedule();
    }
  }

  destroy(): void {
    this.view.contentDOM.removeEventListener(TABLE_WIDTH_EVENT, this.schedule);
    this.dom.remove();
  }

  private readonly schedule = (): void => {
    this.view.requestMeasure({ key: this, read: barsOf, write: (bars) => this.write(bars) });
  };

  private write(bars: readonly Bar[]): void {
    while (this.dom.childElementCount > bars.length) {
      this.dom.lastElementChild!.remove();
    }
    bars.forEach((bar, index) => {
      let element = this.dom.children[index] as HTMLElement | undefined;
      if (element === undefined) {
        element = document.createElement('i');
        element.className = 'cm-change-bar';
        this.dom.append(element);
      }
      element.dataset['proposalMark'] = bar.id;
      element.style.transform = `translate(${bar.left + BAR_X}px, ${bar.top + BAR_INSET_PX}px)`;
      element.style.height = `${Math.max(BAR_INSET_PX, bar.bottom - bar.top - 2 * BAR_INSET_PX)}px`;
    });
  }
}

export const proposalsMargin: Extension = ViewPlugin.fromClass(ProposalsMargin);
