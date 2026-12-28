/**
 * What the next message of the Assistant's chat carries beside its words (split from `state.ts`, req-962): the open
 * note and its chip, the attachments (`attached-files.ts`) and the note's selection. Session state, kept per open
 * note; the conversation itself is the base's.
 */
import type { AskRequest, SelectionFile } from '../shared/ask.js';
import type { AskParts } from './ask-parts.js';
import type { SkillChips } from './skill-chips.js';
import { AttachedFiles, type Attached, type ScratchChip } from './attached-files.js';

/** The open text document at a path — its buffer and owning vault — or null when no tab shows it. */
/** An open text document; `readOnly`: a route's read-only out-of-vault file (SDK 1.179), never a message's note. */
export type NoteDoc = (path: string, vaultId?: string) => { path: string; body: string; vaultId: string | null; readOnly?: boolean } | null;

export class MessageParts {
  /** The active NOTE (for chips + ask context) — independent of the chat. */
  private activePath: string | null = null;
  private readonly excluded = new Set<string>();
  private readonly attached: AttachedFiles;
  /** req-490: the open note's selection, and whether its chip was dropped for the next message. */
  private selected: string | null = null;
  private selectedIn: SelectionFile | null = null;
  private selectionDropped = false;
  /** Files that hold what a web page said, with the page's name (ADR-0152): whichever message carries one says so. */
  private readonly foreignOf = new Map<string, string>();
  private refusedNote: { readonly path: string; readonly words: string } | null = null;

  constructor(
    private readonly noteDoc: NoteDoc,
    private readonly changed: () => void,
    readonly skills: SkillChips,
    /** The page at this path stands for a thing of an ability, whose mark goes along in its place. */
    private readonly isThing: (path: string) => boolean = () => false,
  ) {
    this.attached = new AttachedFiles(() => this.activePath ?? '', changed);
  }

  /** The active note's path (null = no text document open, or one that shows a thing). */
  notePath(): string | null {
    return this.activePath !== null && this.isThing(this.activePath) ? null : this.activePath;
  }

  /** The vault of the active note; null: none, or a tab of no vault. */
  noteVault(): string | null {
    const path = this.notePath();
    return path === null ? null : (this.noteDoc(path)?.vaultId ?? null);
  }

  /** Whether the open note itself rides along (default on); not the file of a skill the message carries: its text goes along already. */
  noteIncluded(): boolean {
    const active = this.notePath();
    return active !== null && !this.excluded.has(active) && !this.skills.all().some(({ vaultId, path }) => path === active && (this.noteDoc(path)?.vaultId ?? vaultId) === vaultId);
  }

  /** Review of 95f3e3f18: why main left the open note out of the last turn (a catalog sentence), or null. */
  noteRefusal(): string | null {
    return this.refusedNote !== null && this.refusedNote.path === this.activePath ? this.refusedNote.words : null;
  }

  setNoteIncluded(on: boolean): void {
    if (this.activePath === null) {
      return;
    }
    if (on) {
      this.excluded.delete(this.activePath);
    } else {
      this.excluded.add(this.activePath);
    }
    this.changed();
  }

  extraFiles(): readonly string[] {
    return this.attached.files();
  }

  /** Attached unsaved scratch tabs (e.g. the search summary). */
  scratchFiles(): readonly ScratchChip[] {
    return this.attached.scratch();
  }

  images(): readonly string[] {
    return this.attached.images();
  }

  addFile(path: string): Attached {
    return path === this.notePath() ? this.includeAgain('This note is already attached.') : this.attached.addFile(path);
  }

  addScratch(docPath: string): Attached {
    // The focused document may BE this tab: the note chip already carries its live buffer.
    return docPath === this.notePath() ? this.includeAgain('This document is already attached.') : this.attached.addScratch(docPath);
  }

  addImage(path: string): Attached {
    return this.attached.addImage(path);
  }

  removeFile(path: string): void {
    this.attached.removeFile(path);
  }

  removeScratch(docPath: string): void {
    this.attached.removeScratch(docPath);
  }

  removeImage(path: string): void {
    this.attached.removeImage(path);
  }

  markForeign(path: string, source: string): void {
    this.foreignOf.set(path, source);
  }

  /** The sources of text from others among `paths`. */
  foreignAmong(paths: readonly string[]): readonly string[] {
    return [...new Set(paths.flatMap((path) => this.foreignOf.get(path) ?? []))];
  }

  /** The open note, whose chip the message carries. */
  openNote(path: string): void {
    // SDK 1.179: a read-only claimed file (a worker's) is never the note, whoever asks -- the focus or a command.
    if (this.noteDoc(path)?.readOnly === true) {
      this.closeNote();
      return;
    }
    this.activePath = path;
    this.changed();
  }

  /** Nothing text-shaped is active (a browser tab, or no pane). */
  closeNote(): void {
    if (this.activePath !== null) {
      this.activePath = null;
      this.changed();
    }
  }

  /** req-490: the selection the composer's chip shows and the next question carries; null: none, or dropped for this message. */
  selection(): string | null {
    return this.selectionDropped ? null : this.selected;
  }

  /** The file that selection lies in, or null. */
  selectionFile(): SelectionFile | null {
    return this.selectionDropped ? null : this.selectedIn;
  }

  /**
   * Follows the note's selection (null or blank: none) and the file it lies in (858's third later change: it rides the
   * ask whatever the note chip says). A changed selection brings a dropped chip back.
   */
  followSelection(text: string | null, file: SelectionFile | null = null): void {
    const next = text !== null && text.trim() !== '' ? text : null;
    this.selectedIn = next === null ? null : file;
    if (next === this.selected) {
      return;
    }
    this.selected = next;
    this.selectionDropped = false;
    this.changed();
  }

  /** The chip's ×: the selection stays out of the next message only. */
  dropSelection(): void {
    this.selectionDropped = true;
    this.changed();
  }

  /**
   * They as they stand now, for a question the chat asks by itself (a Retry, an answered question, an opening);
   * `given`: a selection named for this one.
   */
  now(given: string | undefined): AskParts {
    const text = given ?? this.selection() ?? '';
    return {
      note: this.noteNow(),
      files: this.extraFiles(),
      scratch: this.scratchFiles(),
      images: this.images(),
      selection: text.trim() !== '' ? text : null,
      selectionIn: this.selectedIn,
    };
  }

  /** The message is going out: the selection's × held for it only. */
  sent(): void {
    this.selectionDropped = false;
  }

  /** Why main left the note of the last turn out, or null: its chip says so until a turn takes it. */
  refuse(note: { readonly path: string; readonly words: string } | null): void {
    this.refusedNote = note === null ? null : { path: this.activePath ?? note.path, words: note.words };
  }

  private noteNow(): AskRequest['note'] {
    if (this.activePath === null || !this.noteIncluded()) {
      return null;
    }
    // req-585: the panel's note, not the tab in focus.
    const active = this.noteDoc(this.activePath);
    if (active === null) {
      throw new Error('This note is not open.');
    }
    return { path: active.path, body: active.body, ...(active.vaultId !== null ? { vaultId: active.vaultId } : {}) };
  }

  /** `@` or `+` found the open note: its chip comes back rather than the note riding twice under two mechanisms. */
  private includeAgain(already: string): Attached {
    if (this.noteIncluded()) {
      return { ok: false, reason: already };
    }
    this.setNoteIncluded(true);
    return { ok: true };
  }
}
