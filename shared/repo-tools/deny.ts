/**
 * What the repository tools never read (req-611): secrets and keys, git's own
 * internals, installed dependencies and binaries — by path, before any file is touched, so nothing on
 * the list reaches a model, hosted or local. The decision is the one `ReadGate` (`packages/workspace`,
 * D-303) the engine's ticket content asks too: the workspace's `DenyList` (req-676) — the built-in
 * patterns always, plus what the workspace's `deny:` adds — and the binary files. No pattern lives here.
 * The resolved-path check (a link out of the repository) is `repo-paths.ts`.
 */
import { ReadGate } from '../../packages/workspace/src/deny/read-gate';
import type { DenyList } from '../../packages/workspace/src/deny/deny-list';

const gateOf = (deny: DenyList | undefined): ReadGate => (deny === undefined ? ReadGate.BUILT_IN : ReadGate.over(deny));

/**
 * Why a path is never read, or null when it may be. `path` is repository-relative; `deny` is the
 * workspace's list (the built-in one when absent). The reason never names a pattern.
 */
export function deniedReason(path: string, deny?: DenyList): string | null {
  return gateOf(deny).refusal(path)?.reason ?? null;
}

/** Whether the history may speak of this file: a binary file is no text to read, but no secret either. */
export function isNamablePath(path: string, deny?: DenyList): boolean {
  const kind = gateOf(deny).refusal(path)?.kind;
  return kind === undefined || kind === 'binary';
}

/** Whether the tools may show this path at all (listing, a search hit, a log's path filter). */
export function isReadablePath(path: string, deny?: DenyList): boolean {
  return gateOf(deny).allows(path);
}
