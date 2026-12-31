/** The line of a build in a chat (req-686): a quiet row that opens the work it names (`editor.openHandOver`). */
import type { TranscriptEntry } from '../../../../shared/plugin-api/renderer';
import type { ConversationPanelApi } from '../panel-api';

function handOverRow(api: Pick<ConversationPanelApi, 'editor' | 'i18n'>, text: string, ref: string): HTMLElement {
  const row = document.createElement('button');
  row.type = 'button';
  row.className = 'note-row hand-over-row';
  row.textContent = text;
  row.title = api.i18n.t('conversation.thread.build_open', { ticket: ref });
  row.setAttribute('aria-label', `${text} · ${row.title}`);
  row.addEventListener('click', () => api.editor.openHandOver(ref));
  return row;
}

export function handOverEntry(api: Pick<ConversationPanelApi, 'editor' | 'i18n'>, message: { readonly id: string; readonly text: string }, ref: string): TranscriptEntry {
  return { kind: 'custom', key: `card:${message.id}`, version: `${ref}|${message.text}`, render: () => handOverRow(api, message.text, ref) };
}
