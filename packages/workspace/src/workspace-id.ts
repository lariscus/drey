import { WORKSPACE_ID_PATTERN } from './workspace';

/** Whether `id` is a valid workspace id. */
export function isWorkspaceId(id: string): boolean {
  return WORKSPACE_ID_PATTERN.test(id);
}

/**
 * A new workspace's id from its name: lower-cased, every run of other
 * characters a dash, trimmed; `workspace` when nothing is left; `-2`, `-3` …
 * while it is taken. Minted once and never changed afterwards.
 */
export function mintWorkspaceId(name: string, taken: ReadonlySet<string>): string {
  const base =
    name
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'workspace';
  if (!taken.has(base)) {
    return base;
  }
  for (let n = 2; ; n++) {
    const candidate = `${base}-${n}`;
    if (!taken.has(candidate)) {
      return candidate;
    }
  }
}
