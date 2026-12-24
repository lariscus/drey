/**
 * A file a prompt names instead of carrying its text (SDK 1.230): the model reads what it needs with `vault_read`. The
 * line says what the model needs to decide on that: the path as `vault_read` takes it, what kind of file it is, how long
 * it is, and whether the text the owner sees is saved. Prompt text.
 */
import { isReadAsText } from '../external-document';
import { isDraftPath } from '../structural-folders';
import { ATTACHMENT_TRUNCATED } from './attachments';
import { isAbsoluteNotePath } from './turn-note';

/** Whether `vault_read` can read a file by this name: a text file of a vault, never a draft's snapshot or a file elsewhere. */
export function readableByName(path: string): boolean {
  return !isAbsoluteNotePath(path) && !isDraftPath(path) && isReadAsText(path);
}

/** The path as `vault_read` finds it among several vaults: with the vault's id in front. */
export function readablePath(path: string, vaultId?: string | null): string {
  return vaultId === undefined || vaultId === null || vaultId === '' ? path : `${vaultId}:${path}`;
}

/** What stands behind a file's name in place of its text; `text` absent (an earlier turn's file): its size is not known. */
export function namedOnly(path: string, text?: string, edited = false): string {
  const kind = /\.(md|markdown)$/i.test(path) ? 'Markdown note' : 'text file';
  return `[named only: ${kind}${text === undefined ? '' : sizeOf(text)}${edited ? ', with changes that are not saved yet' : ''}]`;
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
