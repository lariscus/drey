import type { ConversationCard, ConversationCardRenderer } from '../../../shared/plugin-api/renderer';
import { CHANGED_NOTE_CARD, type ChangedNoteData } from '../conversation';
import type { I18nService } from '../i18n';
import { createIconElement } from '../icons/icon';
import type { ChangesService } from './changes.service';

function dataOf(card: ConversationCard): ChangedNoteData {
  const data = card.render?.data as Partial<ChangedNoteData> | undefined;
  if (typeof data?.vaultId !== 'string' || typeof data.path !== 'string' || typeof data.step !== 'string' || typeof data.places !== 'number') {
    throw new Error(`card "${card.id}" names no changed note`);
  }
  return data as ChangedNoteData;
}

/** The line under an answer for one note it changed: a click opens the note, the arrow takes the change back. */
export function changedNoteCard(changes: ChangesService, i18n: I18nService): ConversationCardRenderer {
  return {
    id: CHANGED_NOTE_CARD,
    version: (card) => {
      const at = changes.noteOf(dataOf(card).step);
      return at === undefined ? 'unknown' : (at?.path ?? 'closed');
    },
    draw: (card, context) => {
      const data = dataOf(card);
      // The note may have another name since the answer was given.
      const kept = changes.noteOf(data.step);
      const at = kept ?? data;
      const node = document.createElement('div');
      node.className = 'changed-note';
      const name = at.path.split('/').pop() ?? at.path;

      const open = document.createElement('button');
      open.type = 'button';
      open.className = 'changed-note-open';
      open.title = `${i18n.t('changes.line.open')}: ${at.path}`;
      const [label, count] = [document.createElement('span'), document.createElement('span')];
      label.className = 'changed-note-name';
      label.textContent = name;
      count.className = 'changed-note-count';
      count.textContent = i18n.t('changes.bar.count_short', { count: data.places });
      open.append(createIconElement('pencil'), label, count);
      open.addEventListener('click', () => changes.openNote(at));

      const undo = document.createElement('button');
      undo.type = 'button';
      undo.className = 'icon-btn changed-note-undo';
      const words = i18n.t('changes.line.undo', { note: name });
      undo.disabled = kept === null;
      undo.title = kept === null ? i18n.t('changes.line.closed') : words;
      undo.setAttribute('aria-label', words);
      undo.append(createIconElement('undo'));
      undo.addEventListener('click', () => void changes.undo(at, { first: data.step, last: data.step }));

      node.append(open, undo);
      return { node, destroy: changes.onChange(() => context.rerender()) };
    },
  };
}
