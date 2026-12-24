/**
 * The proposal card in a chat (req-686, SDK 1.117): a build's line is drawn as the hand-over provider's card
 * (`editor.handOverCard` — the tickets plugin's, which keeps itself current), in the Assistant's own chat and in
 * a conversation target's thread alike; the line as written when no provider draws one. One card per line,
 * kept for the life of the thread so a redraw reattaches it instead of mounting another.
 */
import type { HandOverCard, TranscriptEntry } from '../../../../shared/plugin-api/renderer';
import type { ConversationPanelApi } from '../panel-api';

export type HandOverCardEntry = (key: string, ref: string, note: string | undefined, fallback: () => HTMLElement) => TranscriptEntry;

/**
 * Review of req-943: the line as written where no provider draws a card — a quiet row that still opens the work
 * (`editor.openHandOver`), as the Assistant's build line did.
 */
export function handOverRow(api: Pick<ConversationPanelApi, 'editor' | 'i18n'>, text: string, ref: string): HTMLElement {
  const row = document.createElement('button');
  row.type = 'button';
  row.className = 'note-row hand-over-row';
  row.textContent = text;
  row.title = api.i18n.t('conversation.thread.build_open', { ticket: ref });
  row.setAttribute('aria-label', `${text} · ${row.title}`);
  row.addEventListener('click', () => api.editor.openHandOver(ref));
  return row;
}

export function createHandOverCards(api: Pick<ConversationPanelApi, 'editor'>): { entry: HandOverCardEntry; dispose(): void } {
  const cards = new Map<string, HandOverCard | null>();
  const cardOf = (key: string, ref: string, note: string | undefined): HandOverCard | null => {
    if (!cards.has(key)) {
      cards.set(key, api.editor.handOverCard(ref, note));
    }
    return cards.get(key) ?? null;
  };
  return {
    entry: (key, ref, note, fallback) => ({
      kind: 'custom',
      key,
      version: `${ref}|${note ?? ''}`,
      render: () => cardOf(key, ref, note)?.element ?? fallback(),
    }),
    dispose: () => {
      for (const card of cards.values()) {
        card?.dispose();
      }
      cards.clear();
    },
  };
}
