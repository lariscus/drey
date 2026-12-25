/**
 * Turns raw note text into the section records the tag search consumes:
 * split into heading-delimited sections, EVERY section kept — since
 * milestone 33 the untagged ones too, so free-text search covers notes
 * without any inline `#tag` (tag-only queries still require the tags, so
 * untagged sections never surface there) — and the file's base name as the
 * pre-heading part's heading, matched without its extension.
 *
 * The single source of truth for "what the index records for this text".
 * The main-process `SectionIndex` uses it for files on disk; the renderer's
 * search uses it on the live buffer of an open tab, so an unsaved edit is
 * searched exactly as it will be once saved.
 */
import { frontmatterBlock, frontmatterLineCount } from '../frontmatter-end.js';
import { NOTE_FILE } from '../wikilinks.js';
import { splitSections } from '../heading-sections.js';
import { foldedHayOf } from './match.js';
import { sectionTagReader } from './section-tags.js';
import type { SearchableSection } from './types.js';

export function sectionRecordsFor(path: string, content: string): SearchableSection[] {
  const base = path.slice(path.lastIndexOf('/') + 1);
  const out: SearchableSection[] = [];
  const tagsOf = sectionTagReader(content);
  const yaml = frontmatterBlock(content)?.yaml;
  for (const section of splitSections(content)) {
    const heading = section.heading || base;
    const record: SearchableSection = {
      path,
      heading,
      matchHeading: section.heading || base.replace(NOTE_FILE, ''),
      ...(section.heading === '' ? { namedByFile: true } : {}),
      level: section.level,
      ...(out.length === 0 && yaml !== undefined ? { frontmatter: { yaml, lines: frontmatterLineCount(content) } } : {}),
      line: section.line,
      tags: tagsOf(section),
      text: section.text,
      textLine: section.textLine,
      textColumn: section.textColumn,
    };
    out.push({ ...record, foldedHay: foldedHayOf(record) });
  }
  return out;
}
