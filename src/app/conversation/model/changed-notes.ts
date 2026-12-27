import type { ConversationCard, ModelTurn } from '../../../../shared/plugin-api/renderer';

/** The base's card for a note a turn changed or made; `src/app/changes` draws it. */
export const CHANGED_NOTE_CARD = 'core.changed-note';

export interface ChangedNoteData {
  readonly vaultId: string;
  readonly path: string;
  /** The step the text before is kept in; absent on a note that is new. */
  readonly step?: string;
  readonly places?: number;
  /** What the line calls the note; absent: its file name. */
  readonly name?: string;
}

/** One line per note the turn changed or made, whoever answered. */
export function changedNoteCards({ id, turn }: ModelTurn): ConversationCard[] {
  return turn.tool.flatMap((entry, i): ConversationCard[] => {
    if (entry.kind !== 'written' || entry.vault === undefined) {
      return [];
    }
    const kept = entry.step !== undefined && entry.places !== undefined ? { step: entry.step, places: entry.places } : null;
    if (kept === null && entry.created !== true) {
      return [];
    }
    const data: ChangedNoteData = { vaultId: entry.vault, path: entry.path, ...kept, ...(entry.name === undefined ? {} : { name: entry.name }) };
    return [{ id: `${id}.n${i}`, kind: 'card', text: entry.path, asks: false, render: { renderer: CHANGED_NOTE_CARD, data } }];
  });
}
