import type { TagPrefixStyle, TagRoleStyle } from '../../../shared/plugin-api';
import { normalizePrefixDescription } from '../../../shared/tag-roles';
import { normalizeTagPrefix } from '../../../shared/tag-style';

/** A free row being edited in Settings; `prefix` is '' for a freshly added row. */
export interface PrefixRow {
  prefix: string;
  color: string;
  description?: string;
}

/**
 * The stored rows as the Settings page edits them: kept as written (a row
 * that collides with a role stays, so the page can mark it), only rows
 * without a string prefix or colour dropped.
 */
export function readStoredRows(raw: unknown): PrefixRow[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw.flatMap((row: unknown): PrefixRow[] => {
    const record = (row ?? {}) as { prefix?: unknown; color?: unknown; description?: unknown };
    if (typeof record.prefix !== 'string' || typeof record.color !== 'string') {
      return [];
    }
    const description = normalizePrefixDescription(record.description);
    return [{ prefix: record.prefix, color: record.color, ...(description !== undefined ? { description } : {}) }];
  });
}

/**
 * The rows after the tag `from` was renamed to `to`: the colour stored for `from`, and for a prefix below it, goes
 * with the new name. `keepOld` leaves the old row too, for tags that still bear the old name. A row the new name
 * already has wins.
 */
export function renamedPrefixRows(rows: readonly PrefixRow[], from: string, to: string, keepOld: boolean): PrefixRow[] {
  const taken = new Set(rows.map((row) => normalizeTagPrefix(row.prefix)));
  const result = rows.flatMap((row) => {
    const prefix = normalizeTagPrefix(row.prefix);
    if (prefix === null || (prefix !== from && !prefix.startsWith(`${from}/`))) {
      return [row];
    }
    const renamed = `${to}${prefix.slice(from.length)}`;
    const moved = taken.has(renamed) ? [] : [{ ...row, prefix: renamed }];
    return keepOld ? [row, ...moved] : moved;
  });
  return result.length === rows.length && result.every((row, i) => row === rows[i]) ? (rows as PrefixRow[]) : result;
}

/**
 * The stored free prefix rows (`prefixColors`) read defensively (milestone
 * 33, descriptions and roles since req-595): a row needs a valid prefix and
 * a `#rrggbb` colour; the first of two equal prefixes wins; a row that
 * holds a role's prefix is dropped — the role wins.
 */
export function normalizePrefixRows(raw: unknown, roles: readonly TagRoleStyle[]): TagPrefixStyle[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const taken = new Set(roles.map((r) => r.prefix));
  const out: TagPrefixStyle[] = [];
  for (const row of raw) {
    const record = (row ?? {}) as { prefix?: unknown; color?: unknown; description?: unknown };
    const prefix = typeof record.prefix === 'string' ? normalizeTagPrefix(record.prefix) : null;
    const color = record.color;
    if (prefix === null || typeof color !== 'string' || !/^#[0-9a-f]{6}$/i.test(color) || taken.has(prefix)) {
      continue;
    }
    taken.add(prefix);
    const description = normalizePrefixDescription(record.description);
    out.push({ prefix, color: color.toLowerCase(), ...(description !== undefined ? { description } : {}) });
  }
  return out;
}
