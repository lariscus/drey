import type { NoteRewriteResult } from '../../shared/plugin-api';
import { keepEachLineEnding, toLf } from '../../shared/line-endings';
import type { VaultManager } from '../vault-manager';

export interface RewriteTarget {
  readonly path: string;
  readonly vaultId: string;
  /** Who changes the file, for its local history: the plugin's id. */
  readonly origin: string;
}

/** The first attempt, and one more from the text that was in the way. */
const ATTEMPTS = 2;

/**
 * `ctx.vault.rewrite`: `change` turns the file's text into the new one, and the write carries the time the
 * text was read at, so a save that came between is a conflict and never overwritten. It is then tried once
 * more from the fresh text. A file that is not UTF-8 is refused by the write itself. A file that is gone is not made anew.
 */
export async function rewriteFile(
  vault: Pick<VaultManager, 'readFile' | 'writeGuarded'>,
  target: RewriteTarget,
  change: (text: string) => string | null,
): Promise<NoteRewriteResult> {
  const { path, vaultId, origin } = target;
  let { content: raw, modifiedMs } = await vault.readFile(path, vaultId);
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    const before = toLf(raw);
    const after = change(before);
    if (after === null || after === before) {
      return { kind: 'unchanged' };
    }
    const outcome = await vault.writeGuarded(path, keepEachLineEnding(raw, () => after), vaultId, {
      origin,
      baseModifiedMs: modifiedMs,
      mustExist: true,
    });
    if (outcome.kind === 'written') {
      return { kind: 'written', content: toLf(outcome.text) };
    }
    if (outcome.kind !== 'conflict') {
      throw new Error(`Not written: ${path}`);
    }
    raw = outcome.text;
    modifiedMs = outcome.mtimeMs;
  }
  return { kind: 'conflict' };
}
