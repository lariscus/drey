import type { ConversationCard, ModelTurn } from '../../../../shared/plugin-api/renderer';

/** The base's card for a note a turn changed; `src/app/changes` draws it. */
export const CHANGED_NOTE_CARD = 'core.changed-note';

/** The text before is kept in a step of the note, or in the change record beside a drawing. */
export type ChangedNoteData = { readonly vaultId: string; readonly path: string; readonly places: number } & (
  | { readonly step: string; readonly record?: undefined }
  | { readonly record: string; readonly step?: undefined }
);

/** One line per note the turn changed, whoever answered. */
export function changedNoteCards({ id, turn }: ModelTurn): ConversationCard[] {
  return turn.tool.flatMap((entry, i): ConversationCard[] => {
    if (entry.kind !== 'written' || entry.vault === undefined || entry.places === undefined) {
      return [];
    }
    const kept = entry.step !== undefined ? { step: entry.step } : entry.record !== undefined ? { record: entry.record } : null;
    if (kept === null) {
      return [];
    }
    const data: ChangedNoteData = { vaultId: entry.vault, path: entry.path, ...kept, places: entry.places };
    return [{ id: `${id}.n${i}`, kind: 'card', text: entry.path, render: { renderer: CHANGED_NOTE_CARD, data } }];
  });
}
