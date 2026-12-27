import type { ConversationCard, ModelTurn } from '../../../../shared/plugin-api/renderer';

/** The base's card for a note a turn changed; `src/app/changes` draws it. */
export const CHANGED_NOTE_CARD = 'core.changed-note';

export interface ChangedNoteData {
  readonly vaultId: string;
  readonly path: string;
  readonly step: string;
  readonly places: number;
}

/** One line per note the turn changed, whoever answered. */
export function changedNoteCards({ id, turn }: ModelTurn): ConversationCard[] {
  return turn.tool.flatMap((entry, i): ConversationCard[] => {
    if (entry.kind !== 'written' || entry.step === undefined || entry.vault === undefined || entry.places === undefined) {
      return [];
    }
    const data: ChangedNoteData = { vaultId: entry.vault, path: entry.path, step: entry.step, places: entry.places };
    return [{ id: `${id}.n${i}`, kind: 'card', text: entry.path, asks: false, render: { renderer: CHANGED_NOTE_CARD, data } }];
  });
}
