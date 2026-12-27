import type { ConversationCard, ConversationCardRenderer } from '../../../shared/plugin-api/renderer';
import { CHANGED_NOTE_CARD, type ChangedNoteData } from '../conversation';
import type { I18nService } from '../i18n';
import { createIconElement } from '../icons/icon';
import type { ChangesService } from './changes.service';

function dataOf(card: ConversationCard): ChangedNoteData {
  const data = card.render?.data as Partial<ChangedNoteData> | undefined;
  if (typeof data?.vaultId !== 'string' || typeof data.path !== 'string' || (data.step !== undefined && typeof data.places !== 'number')) {
    throw new Error(`card "${card.id}" names no changed note`);
  }
  return data as ChangedNoteData;
}

function noteName(data: ChangedNoteData, path: string): string {
  return data.name ?? path.split('/').pop() ?? path;
}

/** The part of the line that opens the note: its mark, its name and what became of it. */
function openButton(i18n: I18nService, note: { readonly mark: 'pencil' | 'file-text'; readonly name: string; readonly path: string; readonly told: string }, open: () => void): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'changed-note-open';
  button.title = `${i18n.t('changes.line.open')}: ${note.path}`;
  const [label, told] = [document.createElement('span'), document.createElement('span')];
  label.className = 'changed-note-name';
  label.textContent = note.name;
  told.className = 'changed-note-count';
  told.textContent = note.told;
  button.append(createIconElement(note.mark), label, told);
  button.addEventListener('click', open);
  return button;
}

/** The line under an answer for one note it changed or made: a click opens the note, the arrow takes a change back. */
export function changedNoteCard(changes: ChangesService, i18n: I18nService): ConversationCardRenderer {
  return {
    id: CHANGED_NOTE_CARD,
    version: (card) => {
      const { step } = dataOf(card);
      const at = step === undefined ? undefined : changes.noteOf(step);
      return at === undefined ? 'unknown' : (at?.path ?? 'closed');
    },
    draw: (card, context) => {
      const data = dataOf(card);
      const node = document.createElement('div');
      node.className = 'changed-note';
      const { step } = data;
      if (step === undefined) {
        const { path } = data;
        node.append(openButton(i18n, { mark: 'file-text', name: noteName(data, path), path, told: i18n.t('changes.line.new') }, () => changes.openNote(data)));
        return { node };
      }
      // The note may have another name since the answer was given.
      const kept = changes.noteOf(step);
      const at = kept ?? data;
      const name = noteName(data, at.path);
      const open = openButton(i18n, { mark: 'pencil', name, path: at.path, told: i18n.t('changes.bar.count_short', { count: data.places ?? 0 }) }, () => changes.openNote(at));

      const undo = document.createElement('button');
      undo.type = 'button';
      undo.className = 'icon-btn changed-note-undo';
      const words = i18n.t('changes.line.undo', { note: name });
      undo.disabled = kept === null;
      undo.title = kept === null ? i18n.t('changes.line.closed') : words;
      undo.setAttribute('aria-label', words);
      undo.append(createIconElement('undo'));
      undo.addEventListener('click', () => void changes.undo(at, { first: step, last: step }));

      node.append(open, undo);
      return { node, destroy: changes.onChange(() => context.rerender()) };
    },
  };
}
