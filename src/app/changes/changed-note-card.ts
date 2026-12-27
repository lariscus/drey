import type { ConversationCard, ConversationCardRenderer } from '../../../shared/plugin-api/renderer';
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

function keptOf(data: ChangedNoteData, changes: ChangesService, drawings: Drawings, i18n: I18nService): Kept {
  if (data.record === undefined) {
    const range = { first: data.step, last: data.step };
    return { icon: 'pencil', count: i18n.t('changes.bar.count_short', { count: data.places }), open: i18n.t('changes.line.open'), at: changes.noteOf(data.step), undo: (at) => changes.undo(at, range) };
  }
  const { record } = data;
  const at = { vaultId: data.vaultId, path: data.path };
  const isOpen = drawings.isOpen(at, record);
  return {
    icon: 'shapes',
    count: i18n.t('changes.line.drawing_count', { count: data.places }),
    open: i18n.t('changes.line.drawing'),
    // One record holds the changes of several answers.
    ...((drawings.partsOf(at, record) ?? 0) > data.places ? { wider: i18n.t('changes.line.undo_wider') } : {}),
    at: isOpen === undefined ? undefined : isOpen ? at : null,
    undo: () => drawings.undo(at, record),
  };
}

function dataOf(card: ConversationCard): ChangedNoteData {
  const data = card.render?.data as Partial<ChangedNoteData> | undefined;
  if (typeof data?.vaultId !== 'string' || typeof data.path !== 'string' || typeof (data.step ?? data.record) !== 'string' || typeof data.places !== 'number') {
    throw new Error(`card "${card.id}" names no changed note`);
  }
  return data as ChangedNoteData;
}

/** The line under an answer for one note it changed: a click opens the note, the arrow takes the change back. */
export function changedNoteCard(changes: ChangesService, drawings: Drawings, i18n: I18nService): ConversationCardRenderer {
  return {
    id: CHANGED_NOTE_CARD,
    version: (card) => {
      const { at, wider } = keptOf(dataOf(card), changes, drawings, i18n);
      return at === undefined ? 'unknown' : at === null ? 'closed' : `${at.path}${wider ?? ''}`;
    },
    draw: (card, context) => {
      const data = dataOf(card);
      // The note may have another name since the answer was given.
      const change = keptOf(data, changes, drawings, i18n);
      const kept = change.at;
      const at = kept ?? data;
      const node = document.createElement('div');
      node.className = 'changed-note';
      const name = at.path.split('/').pop() ?? at.path;

      const open = document.createElement('button');
      open.type = 'button';
      open.className = 'changed-note-open';
      open.title = `${change.open}: ${at.path}`;
      const [label, count] = [document.createElement('span'), document.createElement('span')];
      label.className = 'changed-note-name';
      label.textContent = name;
      count.className = 'changed-note-count';
      count.textContent = change.count;
      open.append(createIconElement(change.icon), label, count);
      open.addEventListener('click', () => changes.openNote(at));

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
