/**
 * The three built-in tag roles (req-595): meeting, person, topic.
 * A role is a reading of a free inline `#tag` by its configured
 * one-segment prefix — tags stay free labels (ADR-0017), nothing is
 * written into notes and the grammar does not change. The tags plugin
 * owns the configuration (its `prefixRoles` key); this module is the one
 * rule the base and every plugin read a tag's role with.
 *
 * - meeting `#m/{meeting}` — any text after the prefix
 * - person `#p/{name}` (internal) or `#p/{company}/{name}`; a deeper
 *   `#p/…` tag is no person and reads as an ordinary tag
 * - topic `#t/{topic}` — any text after the prefix
 */

import type { TagRoleId, TagRoleMatch, TagRoleStyle } from './plugin-api/search-types.js';
import { TAG_NAME_SOURCE } from './tag-grammar.js';

export type { TagRoleId, TagRoleMatch, TagRoleStyle };

/** The owner's defaults: `m`, `p`, `t` in the colours the free rows had. */
export const DEFAULT_TAG_ROLES: readonly TagRoleStyle[] = [
  { role: 'meeting', prefix: 'm', color: '#c98a3c' },
  { role: 'person', prefix: 'p', color: '#9a6a9e' },
  { role: 'topic', prefix: 't', color: '#7d8f6e' },
];

/** Longest description kept; longer text is cut at this length. */
export const TAG_PREFIX_DESCRIPTION_MAX = 200;

const COLOR = /^#[0-9a-f]{6}$/i;

/**
 * A role's prefix: one tag segment, lower-cased, `#` and trailing `/`
 * stripped, never `task`. Null when the input is not one.
 */
export function normalizeRolePrefix(raw: string): string | null {
  const prefix = raw.trim().toLowerCase().replace(/^#/, '').replace(/\/+$/, '');
  if (prefix === '' || prefix.includes('/') || prefix === 'task') {
    return null;
  }
  return new RegExp(`^${TAG_NAME_SOURCE}$`, 'u').test(prefix) ? prefix : null;
}

/** One line, trimmed, capped; `undefined` when empty or not a string. */
export function normalizePrefixDescription(raw: unknown): string | undefined {
  if (typeof raw !== 'string') {
    return undefined;
  }
  const text = raw.replace(/\s+/g, ' ').trim().slice(0, TAG_PREFIX_DESCRIPTION_MAX).trim();
  return text === '' ? undefined : text;
}

/**
 * The stored `prefixRoles` value read defensively: always all three roles
 * in {@link DEFAULT_TAG_ROLES} order (the Settings card draws them so). A role with an invalid or missing prefix
 * or colour takes its default; if the prefixes then still collide, every
 * prefix goes back to its default (the Settings page refuses a collision,
 * so only a hand-edited file gets here).
 */
export function normalizeTagRoles(raw: unknown): TagRoleStyle[] {
  const stored = new Map<string, Record<string, unknown>>();
  if (Array.isArray(raw)) {
    for (const row of raw) {
      if (row !== null && typeof row === 'object' && typeof (row as { role?: unknown }).role === 'string') {
        stored.set((row as { role: string }).role, row as Record<string, unknown>);
      }
    }
  }
  const roles = DEFAULT_TAG_ROLES.map((fallback): TagRoleStyle => {
    const row = stored.get(fallback.role);
    const prefix = typeof row?.['prefix'] === 'string' ? normalizeRolePrefix(row['prefix']) : null;
    const color = typeof row?.['color'] === 'string' && COLOR.test(row['color']) ? row['color'].toLowerCase() : null;
    const description = normalizePrefixDescription(row?.['description']);
    return {
      role: fallback.role,
      prefix: prefix ?? fallback.prefix,
      color: color ?? fallback.color,
      ...(description !== undefined ? { description } : {}),
    };
  });
  if (new Set(roles.map((r) => r.prefix)).size !== roles.length) {
    return roles.map((r, i) => ({ ...r, prefix: DEFAULT_TAG_ROLES[i].prefix }));
  }
  return roles;
}

/**
 * The role a tag (lower-case, no `#`) has under `roles`, or null. The
 * first segment must equal a role's prefix (`#pm/x` is no person).
 */
export function resolveTagRole(tag: string, roles: readonly TagRoleStyle[]): TagRoleMatch | null {
  const [head, ...rest] = tag.split('/');
  const role = roles.find((r) => r.prefix === head);
  if (role === undefined) {
    return null;
  }
  switch (role.role) {
    case 'meeting':
      return { role: 'meeting', meeting: rest.length > 0 ? rest.join('/') : null };
    case 'topic':
      return { role: 'topic', topic: rest.length > 0 ? rest.join('/') : null };
    case 'person':
      if (rest.length === 0) {
        return { role: 'person', name: null, company: null, internal: false };
      }
      if (rest.length === 1) {
        return { role: 'person', name: rest[0], company: null, internal: true };
      }
      if (rest.length === 2) {
        return { role: 'person', name: rest[1], company: rest[0], internal: false };
      }
      return null;
  }
}
