/**
 * A file a prompt names instead of carrying its text (SDK 1.230): the model reads what it needs with `vault_read`. The
 * line says what the model needs to decide on that: the path as `vault_read` takes it, what kind of file it is, how long
 * it is, and whether the text the owner sees is saved. A short text rides along instead (`ridesAlong`). Prompt text.
 */
import { isReadAsText } from '../external-document';
import { isPdfLine, isPdfPath } from '../pdf-text';
import { isDraftPath } from '../structural-folders';
import { ATTACHMENT_TRUNCATED } from './attachments';
import { isAbsoluteNotePath } from './turn-note';

/**
 * The longest text that rides along although the model could read it, in characters. A read costs a further round,
 * which sends the whole prompt again (about 12,000 characters) and takes the owner seconds: half of that is spared for
 * sure. The description of an element he pointed at (`elementNoteText`) fits with a full name, text, selector and five
 * places in the source; only a page that fills every field to its limit goes beyond.
 */
export const RIDES_ALONG_MAX = 6_000;
/** All of one message's texts that ride along together: less than that further round, and within Pia's context (12,000). */
export const RIDE_TOGETHER_MAX = 10_000;

/**
 * Which of a message's texts ride along, in the order they stand: every one up to `RIDES_ALONG_MAX`, until one no
 * longer fits into `RIDE_TOGETHER_MAX`; that one and all after it are named. Null is a file no tool reads: it rides
 * whatever its length, and takes no room from the others. A PDF has only its line, and is always named: `paths` tells
 * one from a note that begins like that line.
 */
export function ridesAlong(texts: readonly (string | null)[], paths: readonly string[] = []): readonly boolean[] {
  let room = RIDE_TOGETHER_MAX;
  return texts.map((text, at) => {
    if (text === null) {
      return true;
    }
    if (text.length > RIDES_ALONG_MAX || isPdfLine(paths[at] ?? '', text)) {
      return false;
    }
    room = text.length > room ? -1 : room - text.length;
    return room >= 0;
  });
}

/** Whether `vault_read` can read a file by this name: a text file of a vault, or a PDF, never a draft's snapshot or a file elsewhere. */
export function readableByName(path: string): boolean {
  return !isAbsoluteNotePath(path) && !isDraftPath(path) && (isReadAsText(path) || isPdfPath(path));
}

/** The path as `vault_read` finds it among several vaults: with the vault's id in front. */
export function readablePath(path: string, vaultId?: string | null): string {
  return vaultId === undefined || vaultId === null || vaultId === '' ? path : `${vaultId}:${path}`;
}

/** What stands behind a file's name in place of its text; `edited`: the text is a tab's, not saved yet. */
export function namedOnly(path: string, text: string, edited = false): string {
  if (isPdfLine(path, text)) {
    return text; // main said it all when it admitted the file
  }
  const kind = /\.(md|markdown)$/i.test(path) ? 'Markdown note' : 'text file';
  return `[named only: ${kind}${sizeOf(text)}${edited ? ', with changes that are not saved yet' : ''}]`;
}

function sizeOf(text: string): string {
  const cut = text.endsWith(ATTACHMENT_TRUNCATED);
  const known = cut ? text.slice(0, -ATTACHMENT_TRUNCATED.length) : text;
  return known === '' ? ', empty' : `, ${cut ? 'more than ' : ''}${linesOf(known)}, ${known.length} characters`;
}

/** Counted as `vault_read` counts: the empty piece after the last line break is no line. */
function linesOf(text: string): string {
  const lines = text.replace(/\n$/, '').split('\n').length;
  return lines === 1 ? '1 line' : `${lines} lines`;
}
