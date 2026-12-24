import { linkSyntaxOf } from '../../../shared/link-syntax.js';
import { splitSections } from '../../../shared/heading-sections.js';

/**
 * Wikilink extraction for the backlink index (milestone 54), over the
 * base grammar (`shared/wikilinks.ts`): `[[target]]`, `[[target#heading]]`,
 * `[[target|alias]]`, `[[target#heading|alias]]` and embeds (`![[…]]` —
 * the brackets match inside, an embed references its target too).
 *
 * What counts as a link is Drey's one rule (`shared/link-syntax.ts`): YAML
 * frontmatter, code (fenced, indented or inline) and comments hold none.
 */

/** One `[[target]]` occurrence, with where it sits for the panel row. */
export interface LinkOccurrence {
  /** Target (path or note name), trimmed; same-file `[[#heading]]` is skipped. */
  target: string;
  /** `#heading` anchor, trimmed, without the `#`. */
  anchor: string | null;
  /** 1-based line of the `[[`. */
  line: number;
  /** Heading of the section the link sits in (`''` before the first heading). */
  heading: string;
  /** The linking line's text, trimmed, capped for the panel row. */
  snippet: string;
}

const SNIPPET_MAX = 160;

function trimSnippet(line: string): string {
  const flat = line.trim();
  return flat.length > SNIPPET_MAX ? `${flat.slice(0, SNIPPET_MAX).trimEnd()}…` : flat;
}

/** The 1-based section heading for a line, from the fence-aware split. */
function headingAt(sections: ReturnType<typeof splitSections>, line: number): string {
  let heading = '';
  for (const section of sections) {
    if (section.line <= line) {
      heading = section.heading;
    } else {
      break;
    }
  }
  return heading;
}

/**
 * Every wikilink occurrence in `content`, document order. Frontmatter, code
 * and comments are excluded; a same-file `[[#heading]]` (empty target) is not a
 * backlink source and is skipped, like `[[]]` / `[[|alias]]`.
 */
export function extractLinkTargets(content: string): LinkOccurrence[] {
  const sections = splitSections(content);

  const out: LinkOccurrence[] = [];
  let line = 1;
  let lineStart = 0;
  let cursor = 0;
  for (const link of linkSyntaxOf(content).wikilinks) {
    for (let i = cursor; i < link.index; i++) {
      if (content.charCodeAt(i) === 10) {
        line++;
        lineStart = i + 1;
      }
    }
    cursor = link.index;
    if (link.target === '') {
      continue; // `[[#heading]]` — the note itself, not a backlink source.
    }
    out.push({
      target: link.target,
      anchor: link.anchor,
      line,
      heading: headingAt(sections, line),
      snippet: trimSnippet(lineAt(content, lineStart)),
    });
  }
  return out;
}

/** The line of `text` that starts at `start`, without its newline. */
function lineAt(text: string, start: number): string {
  const end = text.indexOf('\n', start);
  return text.slice(start, end === -1 ? text.length : end);
}
