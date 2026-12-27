import { createHash } from 'node:crypto';

/** The most `PLUGIN_ID_PATTERN` takes. */
const LONGEST = 64;

/**
 * The id a plugin of this name gets: its letters and digits, joined by hyphens. A name that leaves nothing to join, such
 * as one in another script, gets an id made from its checksum.
 */
export function pluginIdOf(name: string): string {
  const plain = name.normalize('NFKD').replace(/\p{M}/gu, '').replaceAll('ß', 'ss').toLowerCase();
  const joined = plain.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const id = joined === '' ? `plugin-${createHash('sha256').update(name).digest('hex').slice(0, 6)}` : /^[a-z]./.test(joined) ? joined : `plugin-${joined}`;
  return id.slice(0, LONGEST).replace(/-$/, '');
}
