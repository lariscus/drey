/**
 * One change of a file's text, made where the text is (ADR-0071): in its open tab, saved from there or left unsaved,
 * else on disk through the vault's guarded write. The tools write through it, and so does Undo.
 */
import type { OpenTabOutcome } from '../change-in-tab';
import { keepEachLineEnding } from '../line-endings';
import { NoteChangedError } from '../note-changed';
import type { CurrentText } from './current-text';
import type { ToolVault, VaultToolDeps } from './types';

export interface TextChange {
  readonly vaultId: string;
  readonly path: string;
  /** The file as the change was made from it; null: there is none yet. */
  readonly file: CurrentText | null;
  readonly after: string;
  /** Who writes, for the local versions. */
  readonly origin: string;
  /** An open tab: whether it is saved with the change, and whether it comes to the front. */
  readonly save: boolean;
  readonly reveal: boolean;
}

/** What became of it: an open tab's outcome, or `changed`: the file on disk is another by now and nothing was written. */
export type WrittenText = OpenTabOutcome | 'changed';

/** The text with the line ends the file has; every line left alone keeps its own. */
function onDisk(file: CurrentText | null, after: string): string {
  if (file?.mixed !== undefined) {
    return keepEachLineEnding(file.mixed, () => after);
  }
  return file?.crlf === true ? after.replace(/\n/g, '\r\n') : after;
}

export async function writeText(deps: Pick<VaultToolDeps, 'openDocs' | 'announce'> & { readonly vault: Pick<ToolVault, 'writeFile'> }, change: TextChange): Promise<WrittenText> {
  const { vaultId, path, file, after, origin, save, reveal } = change;
  if (file?.open === true && deps.openDocs !== undefined) {
    return deps.openDocs.apply(vaultId, path, { before: file.text, after }, { save, origin, reveal });
  }
  // Nobody was asked, or he answered a while ago: what is on disk must still be what this change was made from.
  const base = file === null ? { mustBeNew: true } : { mustExist: true, ...(file.modifiedMs === undefined ? {} : { baseModifiedMs: file.modifiedMs }) };
  try {
    await deps.vault.writeFile(path, onDisk(file, after), vaultId, { origin, ...base });
  } catch (error) {
    if (error instanceof NoteChangedError) {
      return 'changed';
    }
    throw error;
  }
  deps.announce({ vaultId, changedPaths: [path], deletedPaths: [] });
  return 'saved';
}
