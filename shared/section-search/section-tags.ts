import { frontmatterLineCount } from '../frontmatter-end.js';
import type { Section } from '../heading-sections.js';
import { extractInlineTags } from '../tag-grammar.js';

/**
 * Reads the inline tags of the sections of one note. Its frontmatter carries none, whatever stands in it (ADR-0017):
 * `tags: #garden` there is a value, not a tag of the first section.
 */
export function sectionTagReader(content: string): (section: Section) => string[] {
  const bodyLine = frontmatterLineCount(content) + 1;
  return ({ heading, line, text, textLine }) => {
    const body = textLine >= bodyLine ? text : text.split('\n').slice(bodyLine - textLine).join('\n');
    return extractInlineTags(line >= bodyLine ? `${heading}\n${body}` : body);
  };
}
