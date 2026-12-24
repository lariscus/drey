import type { DreyPluginApi, SectionHit } from '../../../shared/plugin-api/renderer';
import type { NoteRef } from '../../../shared/note-changes/file-changes';
import { replaceInNote, runTagSearch, sectionRecordsFor, type NoteReplacement, type TagSearchQuery } from '../../../shared/section-search';

/** The text of an open note, which may not be in its file yet. */
export interface NoteText extends NoteRef {
  readonly text: string;
}

/**
 * Search and Replace in the text of open notes. Plain words are matched here. A regular expression goes to the main
 * process, where a thread that can be ended runs it: one that does not come back would freeze the window.
 */
export class NoteTexts {
  constructor(private readonly backend: DreyPluginApi['backend']) {}

  async hits(query: TagSearchQuery, notes: readonly NoteText[]): Promise<readonly SectionHit[]> {
    if (notes.length === 0) {
      return [];
    }
    return query.match?.regex === true
      ? ((await this.backend.invoke('search-texts', { query, notes })) as readonly SectionHit[])
      : notes.flatMap(({ vaultId, path, text }) => runTagSearch(sectionRecordsFor(path, text), query).map((hit) => ({ ...hit, vaultId })));
  }

  async replaced(query: TagSearchQuery, replacement: string, notes: readonly NoteText[]): Promise<readonly NoteReplacement[]> {
    if (notes.length === 0) {
      return [];
    }
    return query.match?.regex === true
      ? ((await this.backend.invoke('replace-in-texts', { query, replacement, notes })) as readonly NoteReplacement[])
      : notes.map(({ path, text }) => replaceInNote(path, text, query, replacement));
  }
}
