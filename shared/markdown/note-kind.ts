/**
 * A note's document class as its frontmatter names it (`kind:`; `specs/frontmatter-schema.md`): `chat` for
 * an assistant conversation, `concept` for a concept (req-678). Pure text in, a word out, line-based so a
 * hand-written frontmatter is read as it stands. The one reader both the tickets plugin's concept mark and
 * the Assistant's concept skills (req-700) go through.
 */

import { frontmatterBlock } from '../frontmatter-end';
const KIND_LINE = /^kind:[ \t]*(.*?)[ \t]*$/m;

/** The `kind:` of a concept (req-678, ADR-0124). */
export const CONCEPT_KIND = 'concept';

const unquoted = (value: string): string => value.replace(/^(['"])(.*)\1$/, '$2');

/** The note's top-level `kind:` value, or null when it has none (no fence, no key, an empty value). */
export function kindOf(text: string): string | null {
  const yaml = frontmatterBlock(text.replace(/\r\n/g, '\n'))?.yaml;
  const value = yaml === undefined ? null : KIND_LINE.exec(yaml)?.[1];
  return value === undefined || value === null || value === '' ? null : unquoted(value);
}

/** Whether the note is a concept: `kind: concept` in its frontmatter. */
export const isConceptNote = (text: string): boolean => kindOf(text) === CONCEPT_KIND;
