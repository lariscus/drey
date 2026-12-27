/**
 * The one write of a note, shared by Drey's vault writes and Drey Service's
 * phone saves (ADR-0060): under the note's
 * cross-process lock, the conflict check against the time the writer last
 * saw, the version of the text about to be replaced, then the atomic
 * replacement. A second save of the same note can only start once the first
 * has replaced the file, so it sees the new time and is asked. A file that is
 * not UTF-8 is never replaced: the write rejects with `OtherEncodingError`.
 */
import { promises as fsp } from 'node:fs';
import * as path from 'node:path';
import type { ReplaceFile } from './history-files';
import type { NoteHistoryStore } from './note-history-store';
import type { NoteLocks } from './note-locks';
import { keepByteOrderMark, utf8TextOf } from './other-encoding';

/** Two reads of one mtime may differ this much (rounding, file systems). */
export const MTIME_TOLERANCE_MS = 2;

export interface NoteWrite {
  /** The note's absolute path. */
  readonly file: string;
  readonly text: string;
  /** Where the replaced text goes in the history: the vault's id and the note's vault-relative path; absent: no version. */
  readonly history?: { readonly vaultId: string; readonly relPath: string };
  /** The history's origin label (`save`, `assistant`, `device`, a plugin id, ...). */
  readonly origin: string;
  /** req-215: the crew run that writes; the history keeps one version per note and run. */
  readonly run?: string;
  readonly throttled?: boolean;
  /** A failed version refuses the write (a phone's save). */
  readonly versionRequired?: boolean;
  /** The mtime the writer last saw; a file now at another time is a conflict. Absent: no check (a forced write). */
  readonly baseMtime?: number;
  /** A create: an existing file is answered, never replaced. */
  readonly mustBeNew?: boolean;
  /** A change of a note's own text: a file that is gone (moved, deleted) is answered, never made anew. */
  readonly mustExist?: boolean;
}

export type NoteWriteOutcome =
  /** `text`: as it is on disk now, a kept byte order mark included. */
  | { readonly kind: 'written'; readonly text: string; readonly mtimeMs: number }
  | { readonly kind: 'conflict'; readonly text: string; readonly mtimeMs: number }
  | { readonly kind: 'exists' }
  | { readonly kind: 'gone' };

export interface GuardedNoteWriterDeps {
  /** Absent only where one process is the only writer (specs of a single class). */
  readonly locks?: NoteLocks;
  /** Absent: no history kept by this writer (a `NoteWrite.history` is then ignored). */
  readonly history?: NoteHistoryStore;
  readonly replace: ReplaceFile;
}

interface DiskNote {
  readonly bytes: Buffer;
  readonly mtimeMs: number;
}

const isMissing = (error: unknown): boolean => {
  const code = (error as NodeJS.ErrnoException | null)?.code;
  return code === 'ENOENT' || code === 'ENOTDIR';
};

/** The time first, then the content (D-161 review): a write landing between them leaves an older time, which asks. */
async function readDisk(file: string): Promise<DiskNote | null> {
  try {
    const stat = await fsp.stat(file);
    return { mtimeMs: stat.mtimeMs, bytes: await fsp.readFile(file) };
  } catch (error) {
    if (isMissing(error)) {
      return null;
    }
    throw error;
  }
}

export class GuardedNoteWriter {
  constructor(private readonly deps: GuardedNoteWriterDeps) {}

  write(request: NoteWrite): Promise<NoteWriteOutcome> {
    const { locks } = this.deps;
    return locks === undefined ? this.writeHeld(request) : locks.forFile(request.file, () => this.writeHeld(request));
  }

  /**
   * The same guard for a file that is no text: `write` runs only while the file holds exactly `expected`. False: it is
   * another one by now, or gone, and nothing was written.
   */
  whileHolding(file: string, expected: Uint8Array, write: () => Promise<void>): Promise<boolean> {
    const { locks } = this.deps;
    const held = async (): Promise<boolean> => {
      const disk = await readDisk(file);
      if (disk === null || !disk.bytes.equals(expected)) {
        return false;
      }
      await write();
      return true;
    };
    return locks === undefined ? held() : locks.forFile(file, held);
  }

  private async writeHeld(request: NoteWrite): Promise<NoteWriteOutcome> {
    const disk = await readDisk(request.file);
    if (disk !== null && request.mustBeNew === true) {
      return { kind: 'exists' };
    }
    if (disk === null && request.mustExist === true) {
      return { kind: 'gone' };
    }
    const replaced = disk === null ? null : utf8TextOf(disk.bytes);
    if (disk !== null && replaced !== null && request.baseMtime !== undefined && Math.abs(disk.mtimeMs - request.baseMtime) > MTIME_TOLERANCE_MS) {
      return { kind: 'conflict', text: replaced, mtimeMs: disk.mtimeMs };
    }
    return this.replace(request, replaced);
  }

  /** The version of the replaced text (null: a new file), then the replacement. */
  private async replace(request: NoteWrite, replaced: string | null): Promise<NoteWriteOutcome> {
    const text = replaced === null ? request.text : keepByteOrderMark(replaced, request.text);
    if (replaced !== null && replaced !== text) {
      await this.keepVersion(request, replaced);
    }
    await fsp.mkdir(path.dirname(request.file), { recursive: true });
    await this.deps.replace(request.file, text);
    return { kind: 'written', text, mtimeMs: (await fsp.stat(request.file)).mtimeMs };
  }

  private async keepVersion(request: NoteWrite, replaced: string): Promise<void> {
    const { history } = request;
    if (history === undefined || this.deps.history === undefined) {
      return;
    }
    await this.deps.history.capture({ vaultId: history.vaultId, relPath: history.relPath, content: replaced, origin: request.origin, ...(request.run === undefined ? {} : { run: request.run }) }, {
      throttled: request.throttled === true,
      required: request.versionRequired === true,
    });
  }
}
