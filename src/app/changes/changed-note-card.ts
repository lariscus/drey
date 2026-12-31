import type { ConversationCard, ConversationCardRenderer } from '../../../shared/plugin-api/renderer';
import { externalDocumentExtension } from '../../../shared/external-document';
import { CHANGED_NOTE_CARD, type ChangedNoteData } from '../conversation';
import type { I18nService } from '../i18n';
import { createIconElement } from '../icons/icon';
import type { ChangeStepsAt } from '../../../shared/ipc/change-steps';
import type { DiagramChangesService } from '../comments';
import type { ChangesService } from './changes.service';

/** What a line needs of the change it stands for. */
interface Kept {
  readonly icon: 'pencil' | 'shapes';
  readonly count: string;
  readonly open: string;
  /** What the arrow does, when that is more than taking back what the line counts. */
  readonly wider?: string;
  /** Null: the text before is not kept any more; `undefined`: not known yet. */
  readonly at: ChangeStepsAt | null | undefined;
  undo(at: ChangeStepsAt): Promise<void>;
}

type Drawings = Pick<DiagramChangesService, 'isOpen' | 'partsOf' | 'undo' | 'onDecided'>;

/** Null: the note is new, and there is no text before. */
function keptOf(data: ChangedNoteData, changes: ChangesService, drawings: Drawings, i18n: I18nService): Kept | null {
  if (data.step !== undefined) {
    const { step, places } = data;
    const range = { first: step, last: step };
    return { icon: 'pencil', count: i18n.t('changes.bar.count_short', { count: places }), open: i18n.t('changes.line.open'), at: changes.noteOf(step), undo: (at) => changes.undo(at, range) };
  }
  if (data.record === undefined) {
    return null;
  }
  const { record, places } = data;
  const at = { vaultId: data.vaultId, path: data.path };
  const isOpen = drawings.isOpen(at, record);
  return {
    icon: 'shapes',
    count: i18n.t('changes.line.drawing_count', { count: places }),
    open: i18n.t('changes.line.drawing'),
    // One record holds the changes of several answers.
    ...((drawings.partsOf(at, record) ?? 0) > places ? { wider: i18n.t('changes.line.undo_wider') } : {}),
    at: isOpen === undefined ? undefined : isOpen ? at : null,
    undo: () => drawings.undo(at, record),
  };
}

function dataOf(card: ConversationCard): ChangedNoteData {
  const data = card.render?.data as Partial<ChangedNoteData> | undefined;
  if (typeof data?.vaultId !== 'string' || typeof data.path !== 'string' || ((data.step ?? data.record) !== undefined && typeof data.places !== 'number')) {
    throw new Error(`card "${card.id}" names no changed note`);
  }
  return data as ChangedNoteData;
}

function noteName(data: ChangedNoteData, path: string): string {
  return data.name ?? path.split('/').pop() ?? path;
}

/** The part of the line that opens the note: its mark, its name and what became of it. */
function openButton(note: { readonly mark: 'pencil' | 'shapes' | 'file-text' | 'calendar'; readonly name: string; readonly title: string; readonly told: string }, open: () => void): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'changed-note-open';
  button.title = note.title;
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
export function changedNoteCard(changes: ChangesService, drawings: Drawings, i18n: I18nService): ConversationCardRenderer {
  return {
    id: CHANGED_NOTE_CARD,
    version: (card) => {
      const kept = keptOf(dataOf(card), changes, drawings, i18n);
      return kept?.at === undefined ? 'unknown' : kept.at === null ? 'closed' : `${kept.at.path}${kept.wider ?? ''}`;
    },
    draw: (card, context) => {
      const data = dataOf(card);
      const node = document.createElement('div');
      node.className = 'changed-note';
      // The note may have another name since the answer was given.
      const change = keptOf(data, changes, drawings, i18n);
      if (change === null) {
        const { path } = data;
        const isCalendar = externalDocumentExtension(path) === 'ics';
        const [open, told] = isCalendar ? (['changes.line.open_calendar', 'changes.line.calendar_file'] as const) : (['changes.line.open', 'changes.line.new'] as const);
        node.append(openButton({ mark: isCalendar ? 'calendar' : 'file-text', name: noteName(data, path), title: `${i18n.t(open)}: ${path}`, told: i18n.t(told) }, () => changes.openNote(data)));
        return { node };
      }
      const kept = change.at;
      const at = kept ?? data;
      const name = noteName(data, at.path);
      const open = openButton({ mark: change.icon, name, title: `${change.open}: ${at.path}`, told: change.count }, () => changes.openNote(at));

      const undo = document.createElement('button');
      undo.type = 'button';
      undo.className = 'icon-btn changed-note-undo';
      const words = change.wider ?? i18n.t('changes.line.undo', { note: name });
      undo.disabled = kept === null;
      undo.title = kept === null ? i18n.t('changes.line.closed') : words;
      undo.setAttribute('aria-label', words);
      undo.append(createIconElement('undo'));
      undo.addEventListener('click', () => void change.undo(at));

      node.append(open, undo);
      const stops = [changes.onChange(() => context.rerender()), drawings.onDecided(() => context.rerender())];
      return { node, destroy: () => stops.forEach((stop) => stop()) };
    },
  };
}
