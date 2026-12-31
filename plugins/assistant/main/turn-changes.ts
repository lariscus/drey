/**
 * What the tools of one turn did to the notes, for the record the chat keeps: per note the sections, and, where the text
 * before is kept as a step, how many places the step has. The count comes from the texts, never from the model.
 */
import { externalDocumentExtension } from '../../../shared/external-document';
import { parseSkill, SKILL_FILE } from '../../../shared/skills';
import { shownChange, withWrite, type ChangeStep } from '../../../shared/change-steps';
import type { ChatToolEntry } from '../shared/chat-note.js';
import { sectionsChanged } from '../shared/note-view.js';

/** One change as the host reports it (`onVaultChange`). */
export interface TurnChange {
  readonly vaultId: string;
  readonly path: string;
  readonly before: string;
  readonly after: string;
  readonly step?: string;
  /** Of a drawing: the change record that keeps the version before. */
  readonly record?: string;
  /** Of a drawing, counted by the tool: its texts are no lines. */
  readonly places?: number;
  /** The Assistant made the note with this change, so the answer has a line for it. */
  readonly created?: true;
}

interface NoteChanges {
  readonly changes: TurnChange[];
  /** The changes of one step as one text before and after. */
  readonly steps: Map<string, readonly ChangeStep[]>;
  /** Parts of a drawing changed, by its record. */
  readonly drawn: Map<string, number>;
}

export class TurnChanges {
  private readonly notes = new Map<string, NoteChanges>();

  add(change: TurnChange): void {
    const key = `${change.vaultId}\n${change.path}`;
    const note = this.notes.get(key) ?? { changes: [], steps: new Map<string, readonly ChangeStep[]>(), drawn: new Map<string, number>() };
    this.notes.set(key, note);
    note.changes.push(change);
    if (change.record !== undefined && change.places !== undefined) {
      note.drawn.set(change.record, (note.drawn.get(change.record) ?? 0) + change.places);
    } else if (change.step !== undefined) {
      const { step, before, after } = change;
      note.steps.set(step, withWrite(note.steps.get(step) ?? [], { request: step, origin: '', at: 0, before, after }, () => step));
    }
  }

  /** The changes of one note, in order. */
  of(vaultId: string, path: string): readonly TurnChange[] {
    return this.notes.get(`${vaultId}\n${path}`)?.changes ?? [];
  }

  /** The turn's record: each step of a note, and the sections of the attached note where its change is in no step. */
  written(attached: { readonly vaultId: string; readonly path: string } | null): ChatToolEntry[] {
    return [...this.notes.values()].flatMap(({ changes, steps, drawn }): ChatToolEntry[] => {
      const { vaultId, path, created } = changes[0]!;
      const named = nameIn(changes[changes.length - 1]!);
      // A file that opens in another program has its line too: from there the owner opens it.
      if (created === true || (externalDocumentExtension(path) !== null && changes[0]!.step === undefined)) {
        return [{ kind: 'written', path, sections: [], vault: vaultId, created: true, ...named }];
      }
      const drawings = [...drawn].map(([record, places]) => ({ kind: 'written' as const, path, sections: [], vault: vaultId, record, places }));
      const kept = [...steps].flatMap(([step, parts]) => {
        const places = parts.reduce((sum, part) => sum + shownChange(part, part.after).places.length, 0);
        return places === 0 ? [] : [{ kind: 'written' as const, path, sections: [], vault: vaultId, step, places, ...named }];
      });
      const rest = changes.filter((change) => change.step === undefined && change.record === undefined);
      return attached?.vaultId === vaultId && attached.path === path && rest.length > 0 ? [...drawings, ...kept, { kind: 'written', path, sections: sectionsChanged(rest) }] : [...drawings, ...kept];
    });
  }
}

/** What a note is called where its file name says nothing: a skill goes by its own name. */
function nameIn({ path, after }: TurnChange): { readonly name?: string } {
  return path.endsWith(`/${SKILL_FILE}`) ? { name: parseSkill(path, after).name } : {};
}
