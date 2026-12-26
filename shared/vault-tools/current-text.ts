/**
 * The text of a file as the user sees it right now (ADR-0071): the buffer
 * of its open tab when there is one — unsaved changes included — and the
 * file on disk otherwise.
 */
import { isLinkedFileRefusal } from '../../packages/workspace/src/deny/linked-file';
import { NO_VAULT, type ToolVault, type VaultToolDeps } from './types';
import type { EditorPlaces } from '../review';

export interface CurrentText {
  /** `\n` line ends. */
  text: string;
  /** Whether the file on disk uses `\r\n` (a tab's buffer keeps its own record of that). */
  crlf: boolean;
  /** A closed file that mixes both endings, as it is on disk: a write keeps the ending of each line. */
  mixed?: string;
  /** Whether the text came from an open tab. */
  open: boolean;
  /** An open tab with typing that is not saved yet. */
  dirty?: true;
  /** D-279: where the open tab holds the note's open changes in `text`, by change id (an open tab only). */
  changes?: EditorPlaces;
  /** When the file on disk was last written, for the write that is made from this text (a file that is not open). */
  modifiedMs?: number;
}

/** `null` when the file neither is open nor exists; rejects with a `LinkedFileRefusal` for a file with a second name. */
export async function currentText(
  deps: Pick<VaultToolDeps, 'openDocs'> & { readonly vault: Pick<ToolVault, 'readFile'> },
  vaultId: string,
  path: string,
): Promise<CurrentText | null> {
  const open = (await deps.openDocs?.peek(vaultId, path)) ?? null;
  if (open !== null) {
    await assertOneName(deps, vaultId, path);
    const text = open.content.replace(/\r\n/g, '\n');
    // Positions belong to the buffer as the tab holds it: kept only while nothing was rewritten here.
    const changes = open.changes !== undefined && text === open.content ? { changes: new Map(Object.entries(open.changes)) } : {};
    return { text, crlf: false, open: true, ...(open.dirty ? { dirty: true as const } : {}), ...changes };
  }
  if (vaultId === NO_VAULT) {
    // A tab that was never saved has no file behind it.
    return null;
  }
  try {
    const { content, modifiedMs } = await deps.vault.readFile(path, vaultId);
    return { text: content.replace(/\r\n/g, '\n'), crlf: content.includes('\r\n'), open: false, ...(/(?<!\r)\n/.test(content) && content.includes('\r\n') ? { mixed: content } : {}), ...(modifiedMs === undefined ? {} : { modifiedMs }) };
  } catch (error) {
    // D-337: a file refused for its second name on disk is there, and the reader says why.
    // One whose place changed while it was read is there as well (`readInPlace`).
    if (isLinkedFileRefusal(error) || (error as { code?: unknown } | null)?.code === 'ESTALE') {
      throw error;
    }
    return null;
  }
}

/** Rejects with a `LinkedFileRefusal` when the file behind an open tab has a second name on disk: its text is that file's. */
export async function assertOneName(deps: { readonly vault: Pick<ToolVault, 'readFile'> }, vaultId: string, path: string): Promise<void> {
  try {
    await (vaultId === NO_VAULT ? null : deps.vault.readFile(path, vaultId));
  } catch (error) {
    if (isLinkedFileRefusal(error)) {
      throw error;
    }
  }
}

/** The unsaved buffers of open files, by `vaultId` + path — what a scan lays over the files it reads. */
export async function unsavedTexts(
  deps: Pick<VaultToolDeps, 'openDocs'>,
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const doc of (await deps.openDocs?.dirty()) ?? []) {
    out.set(unsavedKey(doc.vaultId, doc.path), doc.content.replace(/\r\n/g, '\n'));
  }
  return out;
}

export function unsavedKey(vaultId: string, path: string): string {
  return `${vaultId}\n${path}`;
}
