/**
 * The vault-grade atomic write the engine's own writers share — the Notes API
 * (req-100), Drey Service's vault MCP (req-167), `service.lock` and the
 * engine's `config.json`: a temp file beside the target, flushed, renamed
 * over it; a sync client or a crash sees the old file or the new one, never
 * half of it. The same steps as Drey's `electron/safe-file.ts`, which the
 * engine may not import. The temp name starts with a dot and is unique per
 * write, so nothing that lists notes sees it and two writes never share it.
 *
 * On Windows a rename over a file another handle holds open fails with
 * `EPERM` (measured: most renames fail while a second process reads the
 * target in a loop) — the reader is outside this process, so the rename is
 * retried a few times before it gives up (docs/testing-flakes.md, D-88).
 */
import { randomBytes } from 'node:crypto';
import { promises as fsp } from 'node:fs';
import * as path from 'node:path';

const RENAME_RETRY_DELAYS_MS = [10, 40, 120];
/** The codes a rename over a file another handle holds open fails with on Windows (antivirus, a concurrent reader). */
export const TRANSIENT_RENAME_CODES: ReadonlySet<string> = new Set(['EPERM', 'EBUSY', 'EACCES']);
/** The temp file's name, `.<target>.<8 hex>.tmp` — what a sweep of leftovers matches, nothing else. */
export const ATOMIC_TEMP_NAME = /^\..+\.[0-9a-f]{8}\.tmp$/;
/** The same name as a `.gitignore` pattern: a temp file a crash left is never committed by a folder's `git add -A`. */
export const ATOMIC_TEMP_GLOB = `.*.${'[0-9a-f]'.repeat(8)}.tmp`;

/** The longest part of the target's name a temp name keeps: `.` + it + `.<8 hex>.tmp` stays within a file system's 255. */
const TEMP_NAME_KEEPS = 200;

/**
 * The temp file beside `real`, unique per write. A target name too long for the 14 added characters is cut, so a
 * name that `writeFile` could write is never refused for its temp (Windows answers such a name with ENOENT).
 */
export function tempPathOf(real: string): string {
  return path.join(path.dirname(real), `.${path.basename(real).slice(0, TEMP_NAME_KEEPS)}.${randomBytes(4).toString('hex')}.tmp`);
}

export const errorCode = (error: unknown): string | undefined => (error as NodeJS.ErrnoException | null)?.code;

export interface AtomicReplaceOptions {
  /** The new file's mode; default: the existing file's, else the process default. */
  readonly mode?: number;
  /** The wait between two rename attempts; default a timer. */
  readonly pause?: (ms: number) => Promise<void>;
  /** The rename itself; default `fsp.rename` (a spec injects a held target). */
  readonly rename?: (from: string, to: string) => Promise<void>;
  /** How the text is written; default UTF-8 (the log-in launcher is UTF-16LE, which wscript reads). */
  readonly encoding?: 'utf8' | 'utf16le';
}

/** The refusals a plain write may still get past: no temp file can be made, or another program holds the target. */
const inPlaceMayHelp = new WeakSet<object>();
/** A full disk or quota: writing in place would empty the file first and then fail the same way. */
const NO_SPACE_CODES: ReadonlySet<string> = new Set(['ENOSPC', 'EDQUOT']);

function mayWriteInPlace(error: unknown): never {
  if (error instanceof Object && !NO_SPACE_CODES.has(errorCode(error) ?? '')) {
    inPlaceMayHelp.add(error);
  }
  throw error;
}

/** Replaces `target` with `text` (or bytes) atomically, or throws (the target unchanged, no temp file left). */
export async function atomicReplace(target: string, text: string | Uint8Array, options: AtomicReplaceOptions = {}): Promise<void> {
  const real = await fsp.realpath(target).catch(() => target);
  const existing = options.mode === undefined ? await fsp.stat(real).catch(() => null) : null;
  const mode = options.mode ?? (existing === null ? undefined : existing.mode & 0o777);
  const tmp = tempPathOf(real);
  try {
    const handle = await fsp.open(tmp, 'wx', mode).catch(mayWriteInPlace);
    try {
      await handle.writeFile(text, options.encoding ?? 'utf8');
      await handle.sync();
    } finally {
      await handle.close();
    }
    await renameOver(tmp, real, options).catch(mayWriteInPlace);
  } catch (error) {
    await fsp.rm(tmp, { force: true }).catch(() => undefined);
    throw error;
  }
}

const timerPause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

function renameOver(tmp: string, real: string, options: AtomicReplaceOptions): Promise<void> {
  const rename = options.rename ?? ((from: string, to: string) => fsp.rename(from, to));
  return retryWhileHeld(() => rename(tmp, real), options.pause);
}

/** Runs `op`, and again a few times while another program holds the file; the last attempt's error is thrown. */
export async function retryWhileHeld<T>(op: () => Promise<T>, pause: (ms: number) => Promise<void> = timerPause): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await op();
    } catch (error) {
      const delay = RENAME_RETRY_DELAYS_MS[attempt];
      if (delay === undefined || !TRANSIENT_RENAME_CODES.has(errorCode(error) ?? '')) {
        throw error;
      }
      await pause(delay);
    }
  }
}

/**
 * Writes `text` to `target` atomically; a target another program keeps locked, or a folder that takes no temp file,
 * falls back to a plain write. When the text itself cannot be written (a full disk) the target stays as it was.
 */
export async function atomicWrite(target: string, text: string): Promise<void> {
  try {
    await atomicReplace(target, text);
  } catch (error) {
    if (!(error instanceof Object) || !inPlaceMayHelp.has(error)) {
      throw error;
    }
    await fsp.writeFile(await fsp.realpath(target).catch(() => target), text, 'utf8');
  }
}
