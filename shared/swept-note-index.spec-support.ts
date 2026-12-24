import type { NoteStamp, NoteSweepRequest } from './plugin-api';

/**
 * `ctx.vault.sweepNotes` over a plain list/read pair, for specs (D-161).
 * Each request runs alone: the list, then every note read in order; a
 * note's stamp comes from its text, so a changed text is a changed stamp
 * and an unchanged one is skipped by an index that keeps stamps. A note
 * whose read rejects is listed but never taken, as in the real round.
 */
export function sweepOver(
  list: (vaultId: string) => Promise<readonly string[]>,
  read: (vaultId: string, path: string) => Promise<string>,
): (request: NoteSweepRequest) => Promise<readonly string[]> {
  return async (request) => {
    const paths = await list(request.vaultId);
    for (const path of paths) {
      let content: string;
      try {
        content = await read(request.vaultId, path);
      } catch {
        continue;
      }
      const stamp = stampOf(content);
      if (request.wants(path, stamp)) {
        request.take({ path, content, stamp });
      }
    }
    return paths;
  };
}

function stampOf(content: string): NoteStamp {
  let hash = 0;
  for (let i = 0; i < content.length; i++) {
    hash = (Math.imul(hash, 31) + content.charCodeAt(i)) | 0;
  }
  return { mtimeMs: hash, size: content.length };
}
