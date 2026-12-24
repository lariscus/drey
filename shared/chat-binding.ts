/**
 * The `note` line of a chat note (`specs/frontmatter-schema.md`, Chat notes): the document a chat is bound
 * to, as `vaultId::relativePath`. req-812: a note renamed on Pia's card keeps its chat — the line is
 * rebound to the new path. Pure: the text in, the text out.
 */

import { frontmatterEnd } from './frontmatter-end';

const NOTE_LINE = /^note:[ \t]*(.*?)[ \t]*$/m;

/** The doc key of a chat binding: `<vaultId>::<path>`. */
export function chatBindingKey(vaultId: string, path: string): string {
  return `${vaultId}::${path}`;
}

/** A YAML scalar's value as the line holds it: double-quoted (JSON escapes), single-quoted, or plain. */
function unquoted(raw: string): string | null {
  if (raw.startsWith('"')) {
    try {
      const value: unknown = JSON.parse(raw);
      return typeof value === 'string' ? value : null;
    } catch {
      return null;
    }
  }
  if (raw.startsWith("'")) {
    return raw.endsWith("'") && raw.length >= 2 ? raw.slice(1, -1).replace(/''/g, "'") : null;
  }
  return raw;
}

/**
 * The chat note's text with its `note` line bound to `to` instead of `from`; null when the text has no
 * frontmatter, no `note` line, or one bound elsewhere. Every other byte stays.
 */
export function rebindChatNote(text: string, from: string, to: string): string | null {
  const fence = text.slice(0, frontmatterEnd(text));
  const line = NOTE_LINE.exec(fence);
  if (line === null || unquoted(line[1] ?? '') !== from) {
    return null;
  }
  const head = fence.replace(NOTE_LINE, () => `note: ${JSON.stringify(to)}`);
  return `${head}${text.slice(fence.length)}`;
}
