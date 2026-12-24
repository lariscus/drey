import type { MainPluginContext, SectionSearchScope } from '../../shared/plugin-api';
import { diffStats, lineDiff, type DiffRow } from '../../shared/text-diff';
import { noteFilter, noteKey, type ApplyResult, type NoteRef, type SeenNote } from '../../shared/note-changes/file-changes';
import { textId } from '../../shared/note-changes/text-id';
import { writePatches } from '../../shared/note-changes/write-patches';
import { chatsDirsOf, filterChatHits, patternError, type TagSearchQuery } from '../../shared/section-search';
import type { SectionSearch } from './section-search';

/** What the panel asks for: a preview, or the confirmed change. */
export interface ReplaceRequest {
  readonly query?: TagSearchQuery;
  readonly replacement?: string;
  readonly scope?: SectionSearchScope;
  /** A preview: only these files (one note of the list). An apply: the confirmed notes, each with the text it was `seen` with. */
  readonly files?: readonly SeenNote[];
  /** Notes left out: their tabs hold unsaved text, which the window changes itself. */
  readonly exclude?: readonly NoteRef[];
  /** Leave chat notes alone: *Include chats* is off, so the list does not show them either. */
  readonly excludeChats?: boolean;
}

interface ReplaceOp extends NoteRef {
  readonly seen: string;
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

/** What a replace would do. */
interface ReplacePreview {
  readonly ok: true;
  readonly ops: readonly ReplaceOp[];
  /** Notes with a shown match in which nothing can be replaced. */
  readonly unreplaced: readonly NoteRef[];
  /** Notes with a shown match that are there and could not be read. */
  readonly unreadable: readonly NoteRef[];
}

const toLf = (text: string): string => text.replace(/\r\n/g, '\n');
const words = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** Replace in the files on disk: the preview the confirmation shows, and the change of the confirmed notes. */
export class ReplaceBackend {
  constructor(
    private readonly vault: MainPluginContext['vault'],
    private readonly search: SectionSearch,
    private readonly log: (message: string) => void,
  ) {}

  async preview(request: ReplaceRequest): Promise<ReplacePreview | { ok: false; error: string }> {
    try {
      const query = this.checked(request);
      const ops: ReplaceOp[] = [];
      const unreplaced: NoteRef[] = [];
      const unreadable: NoteRef[] = [];
      for (const note of await this.matching(query, request)) {
        let content: string;
        try {
          content = await this.read(note);
        } catch (error) {
          // Deleted since the search: there is no match any more.
          if ((error as NodeJS.ErrnoException | null)?.code !== 'ENOENT') {
            this.log(`${note.path} could not be read: ${words(error)}`);
            unreadable.push(note);
          }
          continue;
        }
        const { patch, unreplaced: left } = await this.search.replaceIn(note.path, content, query, request.replacement ?? '');
        if (left > 0) {
          unreplaced.push(note);
        }
        if (patch !== null) {
          const { before, after, occurrences, sections } = patch;
          ops.push({ ...note, seen: textId(content), occurrences, sections, ...diffStats(before, after), diff: lineDiff(before, after) });
        }
      }
      return { ok: true, ops, unreplaced, unreadable };
    } catch (error) {
      return { ok: false, error: words(error) };
    }
  }

  /**
   * Goes by the confirmed notes, not by a new search, and changes only the very text the confirmation showed: a note that
   * holds another one by now, or is gone, is named. The write is refused once more when the file changes underneath.
   */
  async apply(request: ReplaceRequest): Promise<ApplyResult> {
    const applied: ApplyResult['applied'][number][] = [];
    const skipped: NoteRef[] = [];
    try {
      const query = this.checked(request);
      for (const { seen, ...note } of request.files ?? []) {
        const result = await this.applyTo(note, seen, query, request.replacement ?? '');
        applied.push(...result.applied);
        skipped.push(...result.skipped);
      }
      return { applied, skipped };
    } catch (error) {
      return { applied, skipped, error: words(error) };
    }
  }

  private async applyTo(note: NoteRef, seen: string | undefined, query: TagSearchQuery, replacement: string): Promise<ApplyResult> {
    try {
      const content = await this.read(note);
      if (textId(content) === seen) {
        const { patch } = await this.search.replaceIn(note.path, content, query, replacement);
        return await writePatches(this.vault, [note], (text) => (text === content ? patch : null), this.log);
      }
    } catch (error) {
      this.log(`${note.path} was not changed: ${words(error)}`);
    }
    return { applied: [], skipped: [note] };
  }

  private async read({ vaultId, path }: NoteRef): Promise<string> {
    return toLf(await this.vault.read(path, { vaultId }));
  }

  private checked(request: ReplaceRequest): TagSearchQuery {
    const query = queryOf(request);
    const broken = patternError(query);
    if (broken !== null) {
      throw new Error(broken);
    }
    return query;
  }

  /** The notes the request covers, as the index has them; each is read and matched again before anything is said about it. */
  private async matching(query: TagSearchQuery, request: ReplaceRequest): Promise<NoteRef[]> {
    const vaults = await this.vault.listVaults();
    const hits = await this.search.all(query, request.scope, vaults.find((vault) => vault.active)?.id ?? null);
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
