import * as fsp from 'node:fs/promises';
import type { ExternalSaveRequest, ExternalSaveResult } from '../shared/ipc-api';
import { keepByteOrderMark, utf8TextOf } from '../packages/workspace/src/note-history/other-encoding';
import { OUTSIDE_VAULTS_HISTORY_ID } from '../shared/external-open';
import type { NoteLocks } from '../packages/workspace/src/note-history/note-locks';
import { inOwnersWords } from './other-encoding';

/** What the guarded save needs of the local note history (ADR-0060) -- `NoteHistoryStore` satisfies it. */
export interface ExternalFileHistory {
  capture(version: { vaultId: string; relPath: string; content: string; origin: string }, options?: { throttled?: boolean }): Promise<boolean>;
}

export { OUTSIDE_VAULTS_HISTORY_ID } from '../shared/external-open';

/** Same slack as `NoteManager`'s guard between two reads of one mtime. */
const MTIME_TOLERANCE_MS = 2;

export interface GuardedSaveOptions {
  readonly maxBytes: number;
  readonly history: ExternalFileHistory | null;
  /** The file's identity in the history index. */
  readonly historyKey: string;
  /** The save lock: the file may lie in a folder of another workspace, which Drey Service writes too. Absent only in specs. */
  readonly locks?: NoteLocks | null;
}

/**
 * The save of a file outside every vault, guarded like `note:save` (req-725,
 * ADR-0060): the path was admitted by the caller. The file must still exist
 * (one deleted behind our back is not re-created in a folder that may be gone)
 * and fit the size cap. A file whose mtime moved since the tab's base comes back
 * as `conflict` and nothing is written; an overwrite first keeps the text it
 * replaces in the local history (the user's plain saves throttled, any other not).
 * The body is written as it is -- nothing added -- with the file's own line
 * ending, in place: a file outside the vaults keeps its identity (hard links,
 * its own permissions);
 * a write that fails half way (a full disk) puts the text it replaced back.
 * A file that is not UTF-8 is refused, forced or not. The check and the write
 * happen under the file's save lock, as every other save of a note.
 */
export function saveGuarded(request: ExternalSaveRequest, options: GuardedSaveOptions): Promise<ExternalSaveResult> {
  return options.locks == null ? saveHeld(request, options) : options.locks.forFile(request.path, () => saveHeld(request, options));
}

async function saveHeld(request: ExternalSaveRequest, options: GuardedSaveOptions): Promise<ExternalSaveResult> {
  const text = request.eol === '\r\n' ? request.body.replace(/\n/g, '\r\n') : request.body;
  if (Buffer.byteLength(text, 'utf-8') > options.maxBytes) {
    throw new Error(`File is larger than ${Math.round(options.maxBytes / (1024 * 1024))} MB and cannot be saved.`);
  }
  const existing = await fsp.stat(request.path).catch(() => null);
  if (existing === null || !existing.isFile()) {
    throw new Error('The file no longer exists at its original location. Use Save as… to keep a copy.');
  }
  const force = request.force === true;
  const origin = request.origin ?? (force ? 'conflict' : 'save');
  const previous = await fsp.readFile(request.path).then(utf8TextOf).catch(inOwnersWords);
  const onDisk = keepByteOrderMark(previous, text);
  if (request.baseModifiedMs !== undefined && !force && Math.abs(existing.mtimeMs - request.baseModifiedMs) > MTIME_TOLERANCE_MS) {
    return {
      content: request.body,
      modifiedMs: request.baseModifiedMs,
      conflict: { content: previous.replace(/\r\n/g, '\n'), modifiedMs: existing.mtimeMs },
    };
  }
  if (options.history !== null && previous !== onDisk) {
    await options.history.capture({ vaultId: OUTSIDE_VAULTS_HISTORY_ID, relPath: options.historyKey, content: previous, origin }, { throttled: origin === 'save' });
  }
  await writeInPlace(request.path, onDisk, previous);
  return { content: keepByteOrderMark(previous, request.body), modifiedMs: (await fsp.stat(request.path)).mtimeMs };
}

/** The file is emptied before it is written, so a failed write puts the old text back; the caller hears of the failure. */
async function writeInPlace(file: string, text: string, previous: string): Promise<void> {
  try {
    await fsp.writeFile(file, text, 'utf-8');
  } catch (error) {
    await fsp.writeFile(file, previous, 'utf-8').catch(() => undefined);
    throw error;
  }
}
