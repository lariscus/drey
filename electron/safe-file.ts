/**
 * Crash-safe file IO for everything the app must not lose: notes in a
 * vault and the JSON files under the user-data dir.
 *
 * - **Atomic replace** (`atomicWriteFile` / `atomicWriteFileSync`): the new
 *   content goes to a temp file beside the target, is flushed, and is then
 *   renamed over it. A crash, a power cut or a sync client reading mid-write
 *   sees either the old file or the new one, never a truncated one. The
 *   temp name starts with a dot, so the file tree, the indexes and the
 *   vault watcher (which all skip dot-entries) never see it.
 * - **Guarded JSON read** (`readJsonObjectGuarded`): a config file that
 *   exists but is damaged is moved aside instead of being silently
 *   replaced by defaults on the next write; one that could not be read stays
 *   where it is and is copied before the next write goes over it.
 *
 * Deliberately free of Electron imports so it runs under the plain-Node
 * spec runner.
 */
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as fsp from 'node:fs/promises';
import * as path from 'node:path';
import { unreadableFiles, type UnreadableFile } from './unreadable-files';

/**
 * Waits between rename attempts. On Windows a virus scanner or a sync
 * client holding the target open for a moment fails the rename with one of
 * the codes below; it is gone a few milliseconds later.
 */
const RENAME_RETRY_DELAYS_MS = [10, 40, 120];
const TRANSIENT_RENAME_CODES = new Set(['EPERM', 'EBUSY', 'EACCES']);

/**
 * Whether a rename failed because something holds the entry -- on Windows a
 * process with a handle inside a folder, or a file opened without sharing.
 * After {@link renameWithRetry} gave up this means "in use by another program".
 */
export function isEntryInUseError(err: unknown): boolean {
  return TRANSIENT_RENAME_CODES.has(errorCode(err) ?? '');
}

function errorCode(err: unknown): string | undefined {
  return (err as NodeJS.ErrnoException | null)?.code;
}

function tempPathFor(target: string): string {
  const suffix = crypto.randomBytes(4).toString('hex');
  return path.join(path.dirname(target), `.${path.basename(target)}.${suffix}.tmp`);
}

/**
 * `fsp.rename` with a short bounded retry on the transient codes above
 * (about 170 ms in all); any other error, or the last attempt's, is thrown.
 */
export function renameWithRetry(from: string, to: string): Promise<void> {
  return retryWhileHeld(() => fsp.rename(from, to));
}

/** Runs `op`, and again a few times while another program holds the file. */
export async function retryWhileHeld<T>(op: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await op();
    } catch (err) {
      const delay = RENAME_RETRY_DELAYS_MS[attempt];
      if (delay === undefined || !TRANSIENT_RENAME_CODES.has(errorCode(err) ?? '')) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
}

/** A full disk or quota: a write into the file itself would empty it first and then fail the same way. */
const NO_SPACE_CODES = new Set(['ENOSPC', 'EDQUOT']);
/** A volume that cannot flush (some network drives): the text is written, only the guarantee against a power cut is missing. */
const NO_FLUSH_CODES = new Set(['EINVAL', 'ENOTSUP', 'EOPNOTSUPP', 'ENOSYS']);

/** The temp file, or null where none can be made (a name too long, a folder that takes no new file). */
async function openTemp(tmp: string, mode: number | undefined): Promise<fsp.FileHandle | null> {
  try {
    return await fsp.open(tmp, 'wx', mode);
  } catch (err) {
    if (NO_SPACE_CODES.has(errorCode(err) ?? '')) {
      throw err;
    }
    return null;
  }
}

/** Writes and flushes the whole content; a failure removes the temp file and is thrown. */
async function fillTemp(handle: fsp.FileHandle, tmp: string, data: string | Uint8Array): Promise<void> {
  try {
    try {
      await handle.writeFile(data);
      await handle.sync().catch((err: unknown) => {
        if (!NO_FLUSH_CODES.has(errorCode(err) ?? '')) {
          throw err;
        }
      });
    } finally {
      await handle.close();
    }
  } catch (err) {
    await fsp.rm(tmp, { force: true }).catch(() => undefined);
    throw err;
  }
}

/**
 * Replaces (or creates) `filePath` with `data` atomically. Strings are
 * written as UTF-8.
 *
 * Falls back to a plain in-place write only where the atomic path cannot
 * apply -- a read-only target (so the error the user saw before still
 * surfaces), a temp file that cannot be made, a rename that another program
 * holding the target refuses. When the content itself cannot be written
 * (a full disk), the file stays as it was and the error is thrown: a plain
 * write would empty it and fail half way.
 */
export async function atomicWriteFile(filePath: string, data: string | Uint8Array): Promise<void> {
  // A linked note is written through; the link is not replaced by a file.
  const target = await fsp.realpath(filePath).catch(() => filePath);
  const existing = await fsp.stat(target).catch(() => null);
  if (existing !== null && (!existing.isFile() || (existing.mode & 0o200) === 0)) {
    await fsp.writeFile(target, data);
    return;
  }
  const tmp = tempPathFor(target);
  const handle = await openTemp(tmp, existing === null ? undefined : existing.mode & 0o777);
  if (handle !== null) {
    await fillTemp(handle, tmp, data);
    try {
      await renameWithRetry(tmp, target);
      return;
    } catch {
      await fsp.rm(tmp, { force: true }).catch(() => undefined);
    }
  }
  await fsp.writeFile(target, data);
}

function removeTempSync(tmp: string): void {
  try {
    fs.rmSync(tmp, { force: true });
  } catch {
    // A leftover temp file is harmless.
  }
}

/** Makes and fills the temp file; false where none can be made. A content that cannot be written throws. */
function writeTempSync(tmp: string, data: string): boolean {
  let fd: number;
  try {
    fd = fs.openSync(tmp, 'wx');
  } catch (err) {
    if (NO_SPACE_CODES.has(errorCode(err) ?? '')) {
      throw err;
    }
    return false;
  }
  try {
    try {
      fs.writeFileSync(fd, data, 'utf-8');
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    return true;
  } catch (err) {
    removeTempSync(tmp);
    throw err;
  }
}

/**
 * The synchronous form, for the small config files written during a call. A file `readJsonObjectGuarded` could
 * not read is copied first; without a copy the write is refused.
 */
export function atomicWriteFileSync(filePath: string, data: string): void {
  keepUnread(filePath);
  const tmp = tempPathFor(filePath);
  if (writeTempSync(tmp, data)) {
    try {
      fs.renameSync(tmp, filePath);
      return;
    } catch {
      removeTempSync(tmp);
    }
  }
  fs.writeFileSync(filePath, data, 'utf-8');
}

/** Files that exist but could not be read in this run, so nobody knows what a write would replace. */
const unread = new Set<string>();

function keepUnread(filePath: string): void {
  if (!unread.has(filePath)) {
    return;
  }
  if (fs.existsSync(filePath) && keepCopy(filePath, 'unread') === null) {
    throw new Error(`${path.basename(filePath)} could not be read and not be copied, so it is not overwritten.`);
  }
  unread.delete(filePath);
}

export type GuardedJsonObject =
  | { kind: 'missing' }
  | { kind: 'ok'; value: Record<string, unknown> }
  | { kind: 'unreadable'; problem: UnreadableFile };

function backupStamp(now: Date): string {
  const pad = (n: number): string => String(n).padStart(2, '0');
  return (
    `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}` +
    `-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
  );
}

/** Where a damaged file is kept: `<name>.corrupt-<timestamp>`. */
export function corruptPathFor(filePath: string, now: Date = new Date()): string {
  return `${filePath}.corrupt-${backupStamp(now)}`;
}

/** Where a file that could not be read is kept before it is overwritten: `<name>.unread-<timestamp>`. */
export function unreadPathFor(filePath: string, now: Date = new Date()): string {
  return `${filePath}.unread-${backupStamp(now)}`;
}

/**
 * Moves an unusable file to `<name>.corrupt-<timestamp>` so the next start
 * finds no file (plain defaults, no second report) and the content stays
 * recoverable by hand. A file that cannot be moved is copied instead.
 */
function setAside(filePath: string, now: Date): string | null {
  const backupPath = corruptPathFor(filePath, now);
  try {
    fs.renameSync(filePath, backupPath);
    return backupPath;
  } catch {
    try {
      fs.copyFileSync(filePath, backupPath);
      return backupPath;
    } catch {
      return null;
    }
  }
}

/**
 * Copies a file to `<name>.<tag>-<timestamp>` and leaves the original in
 * place -- for a file that is still usable but about to lose something on
 * its next write. Returns the copy's path, `null` when it could not be made.
 */
export function keepCopy(filePath: string, tag: string, now: Date = new Date()): string | null {
  const copyPath = `${filePath}.${tag}-${backupStamp(now)}`;
  try {
    fs.copyFileSync(filePath, copyPath);
    return copyPath;
  } catch {
    return null;
  }
}

/** Reads the text, waiting a moment (about 170 ms in all) while another program holds the file. */
export function readHeldSync(filePath: string): string {
  for (let attempt = 0; ; attempt++) {
    try {
      return fs.readFileSync(filePath, 'utf-8');
    } catch (err) {
      const delay = RENAME_RETRY_DELAYS_MS[attempt];
      if (delay === undefined || !isEntryInUseError(err)) {
        throw err;
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, delay);
    }
  }
}

/** The object a settings file holds, or why it is damaged. A hand-edited file may carry a byte-order mark. */
export function parseJsonObject(raw: string): { value: Record<string, unknown> } | { damage: string } {
  try {
    const parsed: unknown = JSON.parse(raw.replace(/^\uFEFF/, ''));
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
      ? { value: parsed as Record<string, unknown> }
      : { damage: 'the file does not hold a JSON object' };
  } catch (err) {
    return { damage: err instanceof Error ? err.message : String(err) };
  }
}

function unreadable(problem: UnreadableFile): GuardedJsonObject {
  unreadableFiles.add(problem);
  return { kind: 'unreadable', problem };
}

/**
 * Reads a JSON file that must hold an object. A missing file is the normal
 * first run; a damaged one -- empty, cut off, not JSON, an array -- is set
 * aside, so the caller can start from defaults without destroying what was
 * there. One that cannot be read at all may be whole: it stays, and
 * `atomicWriteFileSync` copies it before writing. Both are reported.
 */
export function readJsonObjectGuarded(filePath: string, now: Date = new Date()): GuardedJsonObject {
  let raw: string;
  try {
    raw = readHeldSync(filePath);
  } catch (err) {
    if (errorCode(err) === 'ENOENT') {
      return { kind: 'missing' };
    }
    unread.add(filePath);
    return unreadable({ filePath, backupPath: null, leftInPlace: true, reason: err instanceof Error ? err.message : String(err) });
  }
  const parsed = parseJsonObject(raw);
  if ('value' in parsed) {
    return { kind: 'ok', value: parsed.value };
  }
  const backupPath = setAside(filePath, now);
  if (backupPath === null) {
    unread.add(filePath); // neither moved nor copied: the next write tries again before it goes over it
  }
  return unreadable({ filePath, backupPath, leftInPlace: false, reason: parsed.damage });
}
