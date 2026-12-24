import type { MainPluginContext, SectionSearchScope } from '../../shared/plugin-api';
import { diffStats, lineDiff, type DiffRow } from '../../shared/text-diff';
import { noteFilter, noteKey, type ApplyResult, type NoteRef } from '../../shared/note-changes/file-changes';
import { writePatches } from '../../shared/note-changes/write-patches';
import { buildTextMatcher, chatsDirsOf, filterChatHits, patchContent, replaceInNote, type TagSearchQuery } from '../../shared/section-search/search';
import type { SectionIndex } from './section-index';

/** What the panel asks for: a preview, or the confirmed change. */
export interface ReplaceRequest {
  readonly query?: TagSearchQuery;
  readonly replacement?: string;
  readonly scope?: SectionSearchScope;
  /** A preview: only these files (one note of the list). An apply: the confirmed notes. */
  readonly files?: readonly NoteRef[];
  /** Notes left out: their tabs hold unsaved text, which the window changes itself. */
  readonly exclude?: readonly NoteRef[];
  /** Leave chat notes alone: *Include chats* is off, so the list does not show them either. */
  readonly excludeChats?: boolean;
}

interface ReplaceOp extends NoteRef {
  readonly occurrences: number;
  readonly sections: number;
  readonly added: number;
  readonly removed: number;
  readonly diff: DiffRow[];
}

const queryOf = ({ query }: ReplaceRequest): TagSearchQuery => ({
  tags: Array.isArray(query?.tags) ? query.tags : [],
  text: typeof query?.text === 'string' ? query.text : '',
  ...(query?.match !== undefined ? { match: query.match } : {}),
});

const words = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** Replace in the files on disk: the preview the confirmation shows, and the change of the confirmed notes. */
export class ReplaceBackend {
  constructor(
    private readonly vault: MainPluginContext['vault'],
    private readonly index: SectionIndex,
    private readonly log: (message: string) => void,
  ) {}

  /** `unreplaced`: notes with a shown match in which nothing can be replaced. */
  async preview(request: ReplaceRequest): Promise<{ ok: true; ops: ReplaceOp[]; unreplaced: NoteRef[] } | { ok: false; error: string }> {
    try {
      const query = this.checked(request);
      const ops: ReplaceOp[] = [];
      const unreplaced: NoteRef[] = [];
      for (const note of await this.matching(query, request)) {
        let content: string;
        try {
          content = await this.vault.read(note.path, { vaultId: note.vaultId });
        } catch {
          continue; // Gone or unreadable since the search: nothing to replace.
        }
        const { patch, unreplaced: left } = replaceInNote(note.path, content.replace(/\r\n/g, '\n'), query, request.replacement ?? '');
        if (left > 0) {
          unreplaced.push(note);
        }
        if (patch !== null) {
          const { before, after, occurrences, sections } = patch;
          ops.push({ ...note, occurrences, sections, ...diffStats(before, after), diff: lineDiff(before, after) });
        }
      }
      return { ok: true, ops, unreplaced };
    } catch (error) {
      return { ok: false, error: words(error) };
    }
  }

  /**
   * Goes by the confirmed notes, not by a new search: one that is gone or no longer matches is then named instead of
   * falling out unseen.
   */
  async apply(request: ReplaceRequest): Promise<ApplyResult> {
    try {
      const query = this.checked(request);
      return await writePatches(this.vault, request.files ?? [], (text, path) => patchContent(path, text, query, request.replacement ?? ''), this.log);
    } catch (error) {
      return { applied: [], skipped: [], error: words(error) };
    }
  }

  private checked(request: ReplaceRequest): TagSearchQuery {
    const query = queryOf(request);
    const matcher = buildTextMatcher(query);
    if (!matcher.ok) {
      throw new Error(matcher.error);
    }
    return query;
  }

  /** The notes the request covers, as the index has them; each is read and matched again before anything is said about it. */
  private async matching(query: TagSearchQuery, request: ReplaceRequest): Promise<NoteRef[]> {
    const vaults = await this.vault.listVaults();
    const hits = this.index.search(query, request.scope, vaults.find((vault) => vault.active)?.id ?? null);
    const isWanted = noteFilter(request);
    const notes = new Map<string, NoteRef>();
    for (const { vaultId, path } of filterChatHits(hits, request.excludeChats !== true, chatsDirsOf(vaults))) {
      if (vaultId !== undefined && isWanted({ vaultId, path })) {
        notes.set(noteKey({ vaultId, path }), { vaultId, path });
      }
    }
    return [...notes.values()];
  }
}
