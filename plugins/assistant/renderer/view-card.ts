// i18n: catalog
/**
 * req-746 (board *A view Pia defines*): the card of a view Pia proposed. The
 * proposed name with *A view Pia proposes* beside it, a small plan of the regions with their sizes as the host
 * clamped them -- left, the document area with its columns, right, and the bottom dock under them -- her one
 * sentence, and *Keep as view* (the primary action) and *Discard*.
 *
 * *Keep* hands the proposal to the host again (`api.ui.viewProposals.keep`, SDK 1.125), which checks it once
 * more and makes it a saved view of the owner's, opened at once; a refusal then (a name taken since) shows
 * as the card's sentence. *Discard* makes nothing: the card goes. What the owner chose lasts for the session.
 */
import type { DreyPluginApi, TranscriptEntry, ViewPlan, ViewPlanRegion } from '../../../shared/plugin-api/renderer';
import type { ChatViewMeta } from '../shared/chat-note.js';
import { el } from './dom.js';

type CardApi = Pick<DreyPluginApi, 'i18n'> & { readonly ui: Pick<DreyPluginApi['ui'], 'viewProposals'> };

/** What the owner did with one card: kept (the view stands), discarded, or a refusal at *Keep*. */
export type ViewChoice = { readonly kind: 'kept' } | { readonly kind: 'discarded' } | { readonly kind: 'refused'; readonly sentence: string };

export interface ViewCards {
  /** The transcript entry of the card a turn proposed; `id` names the card for this session (chat and turn). */
  entry(id: string, view: ChatViewMeta): TranscriptEntry;
}

/** `chosen`: what he did with each card in this session, by its id. */
export function createViewCards(api: CardApi, rerender: (id: string) => void, chosen: Map<string, ViewChoice> = new Map()): ViewCards {
  const busy = new Set<string>();

  const keep = async (id: string, view: ChatViewMeta): Promise<void> => {
    if (busy.has(id)) {
      return;
    }
    busy.add(id);
    try {
      const verdict = await api.ui.viewProposals.keep({ label: view.label, layout: view.layout });
      chosen.set(id, verdict.ok ? { kind: 'kept' } : { kind: 'refused', sentence: verdict.sentence });
    } finally {
      busy.delete(id);
      rerender(id);
    }
  };

  const card = (id: string, view: ChatViewMeta): HTMLElement => {
    const choice = chosen.get(id);
    if (choice?.kind === 'discarded') {
      const gone = el('div', 'view-card-gone');
      gone.hidden = true;
      return gone;
    }
    const node = el('div', 'view-card');
    const head = el('div', 'view-card-head');
    head.append(el('span', 'view-card-title', view.label), el('span', 'view-card-who', api.i18n.t('assistant.view.who')));
    node.append(head, planNode(api, view.plan));
    const sentence = choice?.kind === 'refused' ? choice.sentence : view.sentence;
    if (sentence !== undefined && sentence !== '') {
      node.appendChild(el('p', 'view-card-note', sentence));
    }
    if (choice?.kind !== 'kept') {
      const actions = el('div', 'view-card-actions');
      const keepButton = el('button', 'target-card-btn primary', api.i18n.t('assistant.view.keep')) as HTMLButtonElement;
      keepButton.type = 'button';
      keepButton.addEventListener('click', () => void keep(id, view));
      const discard = el('button', 'target-card-btn', api.i18n.t('assistant.view.discard')) as HTMLButtonElement;
      discard.type = 'button';
      discard.addEventListener('click', () => {
        chosen.set(id, { kind: 'discarded' });
        rerender(id);
      });
      actions.append(keepButton, discard);
      node.appendChild(actions);
    }
    return node;
  };

  return {
    entry: (id, view) => ({
      kind: 'custom',
      key: `${id}.view`,
      version: `${JSON.stringify(chosen.get(id) ?? null)}|${view.label}`,
      render: () => card(id, view),
    }),
  };
}

/** The small plan: the side regions with their width, the document area with its columns between them, the bottom dock under the row. */
function planNode(api: CardApi, plan: ViewPlan): HTMLElement {
  const box = el('div', 'view-card-plan');
  const row = el('div', 'view-card-row');
  const region = (read: ViewPlanRegion | undefined): void => {
    if (read === undefined) {
      return;
    }
    const cell = el('div', 'view-card-region');
    cell.style.flex = String(read.size);
    cell.append(el('b', undefined, String(read.size)), el('span', undefined, read.panels.join(' · ')));
    row.appendChild(cell);
  };
  region(plan.left);
  const documents = el('div', 'view-card-region view-card-docs');
  // The document area takes the rest: drawn as wide as the frame's at 1360 (the clamp table's 634).
  documents.style.flex = '634';
  for (const column of plan.columns) {
    const cell = el('div', 'view-card-column');
    if (column.width !== undefined) {
      cell.style.flex = String(column.width);
    }
    for (const tab of column.tabs) {
      const what = tab.kind ?? api.i18n.t('assistant.view.note');
      const line = el('span', 'view-card-tab');
      line.append(el('b', undefined, tab.name), el('span', undefined, column.width === undefined ? what : api.i18n.t('assistant.view.share', { what, n: column.width })));
      cell.appendChild(line);
    }
    documents.appendChild(cell);
  }
  row.appendChild(documents);
  region(plan.right);
  box.appendChild(row);
  if (plan.bottom !== undefined) {
    const bottom = el('div', 'view-card-region view-card-bottom');
    bottom.append(el('b', undefined, String(plan.bottom.size)), el('span', undefined, plan.bottom.panels.join(' · ')));
    box.appendChild(bottom);
  }
  return box;
}
