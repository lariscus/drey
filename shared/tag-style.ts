/**
 * Tag prefix colors: a configured prefix (a `/`-namespace like `proj/`) tints
 * every tag under it, everywhere tags render (editor pills, chips in the
 * entry drawer and the dock panels, completion options). Configured on the
 * Tags plugin's settings page; resolved here, base-side, so the same rule
 * colors all surfaces.
 *
 * Resolution: the **longest** configured prefix wins (`proj/frontend` beats
 * `proj` for `#proj/frontend/api`). Unconfigured tags get a deterministic
 * auto color keyed on the tag's first segment, so all of `#xyz/*` shares one
 * hue and the coloring stays stable across sessions without any config.
 *
 * Tag roles (req-595) take part as prefixes of their own: a tag
 * that reads as a role (`shared/tag-roles.ts`) takes the role's colour
 * unless a longer free prefix (`p/acme`) matches; a free row that holds a
 * role's prefix is ignored (the role wins); a `#p/…` tag too deep to be a
 * person is an ordinary tag and never takes the Person colour.
 */

import { TAG_NAME_SOURCE } from './tag-grammar.js';
import type { TagPrefixStyle, TagRoleStyle } from './plugin-api/search-types.js';
import { resolveTagRole } from './tag-roles.js';

export type { TagPrefixStyle };

/** How a tag's color came about — surfaced in tests and tooltips. */
export interface TagStyleInfo {
  color: string;
  origin: 'configured' | 'auto';
  /** The winning prefix's description, when it has one (req-595). */
  description?: string;
}

/**
 * Ten hues at one OKLCH lightness and chroma (L 0.66, C up to 0.13; req-628): no tag shouts louder
 * than another, and the pill ink, mixed toward the mode's heading ink, reads in both modes.
 */
export const TAG_AUTO_PALETTE: readonly string[] = [
  '#d5725a', // terracotta
  '#4fa866', // green
  '#5894e0', // blue
  '#9f7ed6', // violet
  '#c0851f', // amber
  '#0aa99b', // teal
  '#d16e8f', // rose
  '#01a2c5', // cyan
  '#909b2f', // olive
  '#be73b8', // plum
];

/** How much of a tag's hue its ink keeps; the rest is the mode's heading ink (4.5:1 in both modes). */
export const TAG_INK_SHARE = '55%';

/**
 * Normalizes a user-entered prefix: trimmed, lower-cased, leading `#` and
 * trailing `/` stripped. Returns `null` when the remainder is empty or not
 * a valid (possibly multi-segment) tag-name prefix per the grammar.
 */
export function normalizeTagPrefix(raw: string): string | null {
  const cleaned = raw.trim().toLowerCase().replace(/^#/, '').replace(/\/+$/, '');
  if (cleaned === '') {
    return null;
  }
  return new RegExp(`^${TAG_NAME_SOURCE}$`, 'u').test(cleaned) ? cleaned : null;
}

/**
 * Resolves the color for one tag (lower-case, no `#`). Longest configured
 * prefix matching the whole segment chain wins — the role the tag reads
 * as counts as one (see the header); otherwise a stable palette color
 * keyed on the first segment.
 */
export function resolveTagStyle(
  tag: string,
  prefixes: readonly TagPrefixStyle[],
  roles: readonly TagRoleStyle[] = [],
): TagStyleInfo {
  const rolePrefixes = new Set(roles.map((r) => r.prefix));
  const match = resolveTagRole(tag, roles);
  let best: TagPrefixStyle | null =
    match === null ? null : (roles.find((r) => r.role === match.role) ?? null);
  for (const p of prefixes) {
    if (rolePrefixes.has(p.prefix)) {
      continue;
    }
    if (matchesPrefix(tag, p.prefix) && (best === null || p.prefix.length > best.prefix.length)) {
      best = p;
    }
  }
  if (best !== null) {
    return {
      color: best.color,
      origin: 'configured',
      ...(best.description !== undefined ? { description: best.description } : {}),
    };
  }
  const key = tag.split('/', 1)[0] || tag;
  return { color: TAG_AUTO_PALETTE[djb2(key) % TAG_AUTO_PALETTE.length], origin: 'auto' };
}

/**
 * Chip/pill fills for a tag color, mirroring the accent token mixes
 * (`--accent-text` / `--accent-surface` in `src/styles.css`): the hue mixed toward the mode's
 * heading ink (light in Dark, dark in Light; req-628) over a translucent same-hue background.
 */
export function tagChipColors(color: string): { fg: string; bg: string } {
  return {
    fg: `color-mix(in srgb, ${color} ${TAG_INK_SHARE}, var(--text-heading, #e4e5e7))`,
    bg: `color-mix(in srgb, ${color} 16%, transparent)`,
  };
}

/** `tag === prefix` or `tag` extends it at a `/` boundary. */
export function matchesPrefix(tag: string, prefix: string): boolean {
  return tag === prefix || tag.startsWith(`${prefix}/`);
}

/** djb2 — tiny, stable across sessions and platforms; plenty for hue pick. */
function djb2(text: string): number {
  let h = 5381;
  for (let i = 0; i < text.length; i++) {
    h = (h * 33 + text.charCodeAt(i)) >>> 0;
  }
  return h;
}
