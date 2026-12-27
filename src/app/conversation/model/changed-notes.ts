import type { ConversationCard, ModelTurn } from '../../../../shared/plugin-api/renderer';

/** The base's card for a note a turn changed or made; `src/app/changes` draws it. */
export const CHANGED_NOTE_CARD = 'core.changed-note';

/** The text before is kept in a step of the note, or in the change record beside a drawing; in neither: the note is new. */
export type ChangedNoteData = { readonly vaultId: string; readonly path: string; /** What the line calls the note; absent: its file name. */ readonly name?: string } & (
  | { readonly step: string; readonly record?: undefined; readonly places: number }
  | { readonly record: string; readonly step?: undefined; readonly places: number }
  | { readonly step?: undefined; readonly record?: undefined; readonly places?: undefined }
);

function keptIn({ step, record, places }: Extract<ModelTurn['turn']['tool'][number], { kind: 'written' }>): Pick<ChangedNoteData, 'step' | 'record' | 'places'> | null {
  return places === undefined ? null : step !== undefined ? { step, places } : record !== undefined ? { record, places } : null;
}

/** One line per note the turn changed or made, whoever answered. */
export function changedNoteCards({ id, turn }: ModelTurn): ConversationCard[] {
  return turn.tool.flatMap((entry, i): ConversationCard[] => {
    if (entry.kind !== 'written' || entry.vault === undefined) {
      return [];
    }
    const kept = keptIn(entry);
    if (kept === null && entry.created !== true) {
      return [];
    }
    const data = { vaultId: entry.vault, path: entry.path, ...kept, ...(entry.name === undefined ? {} : { name: entry.name }) } as ChangedNoteData;
    return [{ id: `${id}.n${i}`, kind: 'card', text: entry.path, asks: false, render: { renderer: CHANGED_NOTE_CARD, data } }];
  });
}
