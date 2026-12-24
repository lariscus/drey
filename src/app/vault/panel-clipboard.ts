/**
 * The Files panel's in-app clipboard (req-765: the whole selection, not
 * one entry): what *Copy* marked and *Paste* copies. Pure helpers that
 * keep it in step with deletes and renames.
 */

/** One entry marked with *Copy*. */
export interface PanelClipEntry {
  readonly vaultId: string;
  readonly path: string;
  readonly name: string;
}

/** `path` itself or anything under it, in the same vault. */
function isAtOrUnder(entry: PanelClipEntry, vaultId: string, path: string): boolean {
  return entry.vaultId === vaultId && (entry.path === path || entry.path.startsWith(`${path}/`));
}

/** The clipboard without the entries a delete of `path` took away. */
export function clipAfterDelete(
  clip: readonly PanelClipEntry[],
  vaultId: string,
  path: string,
): readonly PanelClipEntry[] {
  const kept = clip.filter((e) => !isAtOrUnder(e, vaultId, path));
  return kept.length === clip.length ? clip : kept;
}

/** The clipboard after an entry moved from `fromRel` to `toRel`: entries at or under it follow. */
export function clipAfterRelocate(
  clip: readonly PanelClipEntry[],
  from: { readonly vaultId: string; readonly path: string },
  to: { readonly vaultId: string; readonly path: string },
): readonly PanelClipEntry[] {
  if (!clip.some((e) => isAtOrUnder(e, from.vaultId, from.path))) {
    return clip;
  }
  return clip.map((e) => {
    if (!isAtOrUnder(e, from.vaultId, from.path)) {
      return e;
    }
    const path = to.path + e.path.slice(from.path.length);
    return { vaultId: to.vaultId, path, name: path.slice(path.lastIndexOf('/') + 1) };
  });
}

/**
 * The entries to mark, without the ones already covered by a selected
 * folder they sit in (copying the folder copies them), in their order.
 */
export function withoutNested(entries: readonly PanelClipEntry[]): PanelClipEntry[] {
  return entries.filter(
    (e) => !entries.some((outer) => outer !== e && outer.vaultId === e.vaultId && e.path.startsWith(`${outer.path}/`)),
  );
}
