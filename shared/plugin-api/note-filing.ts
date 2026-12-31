/**
 * Filing a text as a note of the owner's (`ctx.vault.filing`, SDK 1.248): he picks a folder and a name on a card, and the
 * text becomes a new note there or a section at the end of the note of that name. It never replaces a text. The rules of
 * the vault tools hold for the place: a folder a model may not change is none, whoever picked it.
 */

/** A folder a note can be filed in. `path`: vault-relative with `/`, empty for the vault's top level. */
export interface FilingFolder {
  readonly vaultId: string;
  readonly vault: string;
  readonly path: string;
}

/** The place of a note: its vault and its vault-relative path with the file name. */
export interface FilingPlace {
  readonly vaultId: string;
  readonly path: string;
}

/**
 * What stands at a place: nothing (`free`), a note (`taken`), a place no model may change, one of the app's own, or one whose
 * files act later: hidden folders, templates, prompts, an agent's instruction files (`closed`), or the path is no name a file can have (`invalid`).
 */
export type FilingState = 'free' | 'taken' | 'closed' | 'invalid';

/** What the words of the conversation were made of: its reader and its reads (ADR-0141, ADR-0152). */
export interface FilingReads {
  /** The conversation's connection may read *Private* folders. */
  readonly mayReadPrivate: boolean;
  /** The conversation read a *Private* folder. */
  readonly private: boolean;
  /** The sources of text from others it read. */
  readonly foreign: readonly string[];
}

/** The step a changed note is kept in, for *Undo*, with its text before and after. */
export interface FilingStep {
  readonly step: string;
  readonly before: string;
  readonly after: string;
}

/**
 * `error`: the refusal in the words of the vault tools; `declined`: it was the owner's no in the comparison. `unsaved`: the
 * note's tab holds typing that is not saved. On a refusal nothing was added; on `ok` the text may be in the tab alone, so
 * whoever holds it keeps it.
 */
export type FilingResult = { readonly ok: true; readonly path: string; readonly step?: FilingStep; readonly unsaved?: true } | { readonly ok: false; readonly error: string; readonly declined?: true; readonly unsaved?: true };

export interface NoteFilingApi {
  /** The folders of the workspace's vaults a note can be filed in, by vault and name. */
  folders(reads: Pick<FilingReads, 'mayReadPrivate'>): Promise<readonly FilingFolder[]>;
  check(place: FilingPlace, reads: Pick<FilingReads, 'mayReadPrivate'>): Promise<FilingState>;
  /**
   * A new note with this text, without a further question: call it only on the owner's click, on a card that named what
   * the conversation read. Refused where a note stands already.
   */
  create(place: FilingPlace, text: string, reads: Pick<FilingReads, 'mayReadPrivate'>): Promise<FilingResult>;
  /**
   * The text as a section at the end of the note that is there. It is kept as a step he can take back, and asked with the
   * comparison after a *Private* read, or where the note acts as an instruction later and text from others was read (ADR-0225).
   */
  append(place: FilingPlace, text: string, reads: FilingReads): Promise<FilingResult>;
}
