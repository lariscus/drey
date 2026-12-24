import * as fsp from 'node:fs/promises';
import * as path from 'node:path';
import { decodeClaimedText, MAX_CLAIMED_TEXT_BYTES } from '../shared/external-open';
import { i18n, type MessageKey, type MessageParams } from '../shared/i18n';
import { deniedPath, relativeWithin } from '../shared/read-deny';
import { hasOtherNames } from '../packages/workspace/src/deny/linked-file';

/** What a claimed read needs of the disk; the real one is `node:fs/promises`. A spec swaps a file between the steps. */
export interface ClaimedReadFs {
  realpath(file: string): Promise<string>;
  open(file: string): Promise<ClaimedReadHandle>;
  lstat(file: string): Promise<{ readonly ino: bigint; readonly dev: bigint }>;
}

export interface ClaimedReadHandle {
  stat(): Promise<{ isFile(): boolean; readonly size: bigint; readonly ino: bigint; readonly dev: bigint; readonly nlink: bigint; readonly mtimeMs: bigint }>;
  /** At most `max` bytes from the start of the file. */
  read(max: number): Promise<Uint8Array>;
  close(): Promise<void>;
}

export const NODE_CLAIMED_READ_FS: ClaimedReadFs = {
  realpath: (file) => fsp.realpath(file),
  open: async (file) => {
    const handle = await fsp.open(file, 'r');
    return {
      stat: () => handle.stat({ bigint: true }),
      read: async (max) => {
        const buffer = Buffer.alloc(max);
        let filled = 0;
        while (filled < max) {
          const { bytesRead } = await handle.read(buffer, filled, max - filled, filled);
          if (bytesRead === 0) {
            break;
          }
          filled += bytesRead;
        }
        return buffer.subarray(0, filled);
      },
      close: () => handle.close(),
    };
  },
  lstat: (file) => fsp.lstat(file, { bigint: true }),
};

/** What a claimed read hands back: the file's real path, its text and its mtime. */
export interface ClaimedText {
  readonly real: string;
  readonly content: string;
  readonly modifiedMs: number;
}

const fold = (file: string): string => (process.platform === 'win32' ? file.toLowerCase() : file);

/**
 * Whether the read deny list closes the file (secrets and closed folders; a binary extension is left to the text
 * test), judged by its path relative to the claim's root when the route gives one, else by the absolute path.
 */
function secret(file: string, root: string | null): boolean {
  const judged = root === null ? file : (relativeWithin(root, file) ?? file);
  return deniedPath(judged)?.reason === 'secret';
}

const tooLarge = (limit: number): Error => fail('external.read.too_large', { mb: Math.round(limit / (1024 * 1024)) });

/** The checks on the open handle: a regular file of one link, within the cap, still the file at the real path. */
async function assertSameFile(handle: ClaimedReadHandle, real: string, limit: number, fs: ClaimedReadFs): Promise<{ readonly mtimeMs: bigint }> {
  const stat = await handle.stat();
  if (!stat.isFile()) {
    throw fail('external.read.not_text');
  }
  if (hasOtherNames(stat)) {
    throw fail('external.read.hard_link');
  }
  if (stat.size > BigInt(limit)) {
    throw tooLarge(limit);
  }
  const again = path.resolve(await fs.realpath(real));
  const there = await fs.lstat(real);
  if (fold(again) !== fold(real) || there.ino !== stat.ino || there.dev !== stat.dev) {
    throw fail('external.read.moved');
  }
  return stat;
}

const fail = (key: MessageKey, params?: MessageParams): Error => new Error(i18n.t(key, params));

/**
 * SDK 1.179 (req-999, ADR-0054): the read of a file a plugin's route claims and
 * marks read-only. The path is resolved once; the claim is asked again of that real path (and names its root), the
 * read deny list judges the path and the real path relative to that root, and the file is opened there. What is read
 * is what the handle holds, and only when it is a regular file (`fstat`: a FIFO is never read) with one link (a hard
 * link is a second name of a file elsewhere), the real path still resolves to itself and `lstat` there names the
 * handle's file (no link put in its place or above it after the check), at most the cap -- never more than the cap
 * and one byte is read -- as text (`decodeClaimedText`). Every refusal is a catalog sentence.
 * Not chosen: a viewer of the plugin's own (a second editor surface), and any extension for every claim (the ticket
 * documents' route claims a whole tree and would then serve and save each text file in it).
 */
export async function readClaimedText(
  absolutePath: string,
  claimed: (real: string) => { readonly root: string | null } | null,
  cap: number,
  fs: ClaimedReadFs = NODE_CLAIMED_READ_FS,
): Promise<ClaimedText> {
  const limit = Math.min(cap, MAX_CLAIMED_TEXT_BYTES);
  const real = path.resolve(await fs.realpath(absolutePath));
  const claim = claimed(real);
  if (claim === null) {
    throw fail('external.read.moved');
  }
  if (secret(path.resolve(absolutePath), claim.root) || secret(real, claim.root)) {
    throw fail('external.read.denied');
  }
  const handle = await fs.open(real);
  try {
    const stat = await assertSameFile(handle, real, limit, fs);
    const decoded = decodeClaimedText(await handle.read(limit + 1), limit);
    if ('refused' in decoded) {
      throw decoded.refused === 'too-large' ? tooLarge(limit) : fail(decoded.refused === 'encoding' ? 'external.read.encoding' : 'external.read.not_text');
    }
    return { real, content: decoded.text, modifiedMs: Number(stat.mtimeMs) };
  } finally {
    await handle.close();
  }
}
