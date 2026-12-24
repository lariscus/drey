/**
 * The comment files of the vaults on Drey's disk (ADR-0113): Node's file system behind `CommentFiles`, and what a
 * moved or copied folder does to the comment files in it.
 */
import * as fs from 'node:fs';
import * as fsp from 'node:fs/promises';
import * as path from 'node:path';
import { CommentFiles, isReviewSidecar, REVIEW_SIDECAR_SUFFIX, type CommentDisk, type FileLock } from '../shared/review';
import { assertUtf8File, utf8TextOf } from '../packages/workspace/src/note-history/other-encoding';
import { inOwnersWords } from './other-encoding';
import { atomicWriteFile, renameWithRetry, retryWhileHeld } from './safe-file';

/** A case-only rename of a file, which a case-insensitive disk needs in two steps. */
type RenameCase = (from: string, to: string) => Promise<void>;

/** One process alone (specs of the manager): nothing to wait for. */
const NO_LOCK: FileLock = { forFile: (_file, task) => task() };

/** The vaults' comment files, changed under `lock`. */
export function commentFilesOn(renameCase: RenameCase, lock: FileLock = NO_LOCK): CommentFiles {
  const disk: CommentDisk = {
    exists: async (file) => fs.existsSync(file),
    read: (file) => fsp.readFile(file).then(utf8TextOf).catch(inOwnersWords),
    write: async (file, text) => {
      await assertUtf8File(file).catch(inOwnersWords);
      await atomicWriteFile(file, text);
    },
    move: async (from, to) => {
      if (from.toLowerCase() === to.toLowerCase()) {
        await renameCase(from, to);
        return;
      }
      await renameWithRetry(from, to).catch(async (error: NodeJS.ErrnoException) => {
        if (error.code !== 'EXDEV') {
          throw error;
        }
        // Another vault may be on another drive.
        await fsp.cp(from, to, { force: false, errorOnExist: true });
        await retryWhileHeld(() => fsp.rm(from, { force: true }));
      });
    },
    copy: (from, to) => fsp.cp(from, to, { force: false, errorOnExist: true }),
    remove: (file) => retryWhileHeld(() => fsp.rm(file, { force: true })),
  };
  return new CommentFiles(disk, lock);
}

/** A folder moved or was copied to `dir`, now `rel` in its vault: the comment files in it name their files anew. */
export async function retargetUnder(files: CommentFiles, dir: string, rel: string): Promise<void> {
  for (const sidecar of await sidecarsUnder(dir)) {
    const file = sidecar.slice(0, -REVIEW_SIDECAR_SUFFIX.length);
    const inside = path.relative(dir, file).split(path.sep).join('/');
    await files.retarget(file, `${rel}/${inside}`).catch(() => undefined);
  }
}

async function sidecarsUnder(dir: string): Promise<string[]> {
  const out: string[] = [];
  const entries = await fsp.readdir(dir, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory() && !entry.name.startsWith('.')) {
      out.push(...(await sidecarsUnder(full)));
    } else if (entry.isFile() && isReviewSidecar(entry.name) && entry.name.endsWith(REVIEW_SIDECAR_SUFFIX)) {
      out.push(full);
    }
  }
  return out;
}
