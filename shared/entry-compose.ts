/**
 * Builds the Markdown block the entry drawer writes into a document. Pure
 * and shared: the renderer composes the preview and the actual text from
 * the same function, so what the drawer shows and what lands in the file
 * cannot drift apart.
 *
 * The block is a **chosen template** (`AppConfig.entry`, see
 * `shared/app-config.ts`) with `{{time}} {{date}} {{datetime}} {{title}}
 * {{tags}} {{content}}` substituted. `{{title}}` expands to `''` or
 * ` — <Topic>`; `{{tags}}` to `''` or `#a #b`; `{{content}}` to the body.
 * After substitution, blank lines are collapsed and a trailing rule line
 * is dropped -- so an empty entry stays byte-identical to a bare
 * `## HH:mm` for every template.
 *
 * The built-in "Classic" template (`CLASSIC_ENTRY_PATTERN`) reproduces the
 * pre-template shape exactly.
 */
import { CLASSIC_ENTRY_PATTERN } from './app-config';
import { frontmatterEnd } from './frontmatter-end';
import { substitutePlaceholders } from './placeholders';
import { formatDate, formatDateTime, formatTime } from './timestamp';

/** What the drawer collected. All parts optional except the text. */
export interface EntryDraft {
  /** The prominent TOPIC field. Empty string when the user left it blank. */
  topic: string;
  /** Body Markdown, as typed. */
  text: string;
  /** Bare tag names, no leading `#`. */
  tags: readonly string[];
}

export const EMPTY_ENTRY_DRAFT: EntryDraft = {
  topic: '',
  text: '',
  tags: [],
};

/** The already-resolved placeholder values a template pattern is filled with. */
export interface EntryParts {
  time: string;
  date: string;
  datetime: string;
  /** `''` or ` — <Topic>` (dropped straight into a heading line). */
  title: string;
  /** `''` or `#a #b`. */
  tags: string;
  /** `''` or the body Markdown. */
  content: string;
}

/** `#tag #tag`, or `''` when nothing is tagged. */
export function formatEntryMeta(draft: EntryDraft): string {
  return clean(draft.tags)
    .map((tag) => `#${tag.replace(/^#/, '')}`)
    .join(' ');
}

/**
 * Fills `pattern`'s placeholders and tidies the result:
 *  - a pattern line that was **only** placeholder(s) and renders empty is
 *    dropped entirely (so an empty entry is a bare `## HH:mm` for any
 *    template, and "Classic" stays byte-identical to the old output);
 *  - per-line trailing whitespace stripped, runs of blank lines collapsed
 *    to one, no leading or trailing blank line;
 *  - a trailing horizontal-rule line removed (a topic-only "Ruled" entry
 *    would otherwise end on a dangling `---`).
 */
export function substituteEntryTemplate(pattern: string, parts: EntryParts): string {
  const rendered: string[] = [];
  for (const patternLine of pattern.split('\n')) {
    const filled = substitutePlaceholders(patternLine, { ...parts });
    if (filled === '' && /\{\{\w+\}\}/.test(patternLine)) {
      continue;
    }
    rendered.push(filled);
  }

  const lines: string[] = [];
  for (const raw of rendered.join('\n').split('\n')) {
    const line = raw.replace(/[ \t]+$/, '');
    if (line === '') {
      if (lines.length > 0 && lines[lines.length - 1] !== '') {
        lines.push('');
      }
    } else {
      lines.push(line);
    }
  }
  while (lines.length > 0 && lines[lines.length - 1] === '') {
    lines.pop();
  }
  while (lines.length > 0 && /^(-{3,}|\*{3,}|_{3,})$/.test(lines[lines.length - 1])) {
    lines.pop();
  }
  return lines.join('\n');
}

/**
 * The full entry block for `pattern`, without a trailing newline. `now` is
 * injectable so tests (and a future "backdate this entry") don't depend on
 * wall time.
 */
export function composeEntry(draft: EntryDraft, pattern: string, now: Date = new Date()): string {
  const topic = draft.topic.trim();
  return substituteEntryTemplate(pattern, {
    time: formatTime(now),
    date: formatDate(now),
    datetime: formatDateTime(now),
    title: topic === '' ? '' : ` — ${topic}`,
    tags: formatEntryMeta(draft),
    content: draft.text.replace(/\r\n/g, '\n').replace(/\s+$/, ''),
  });
}

/** A file's text as an entry pattern: frontmatter and trailing whitespace dropped, `\n` line ends. */
export function entryPatternFrom(content: string): string {
  const text = content.replace(/\r\n/g, '\n');
  const body = text.slice(frontmatterEnd(text)).replace(/^\n+/, '').replace(/\s+$/, '');
  return body === '' ? CLASSIC_ENTRY_PATTERN : body;
}

/** Stands for the text while the block is composed: the composer folds blank lines, and a text is kept as it was typed. */
const TEXT_MARK = '\uE000';

/**
 * The entry block of a quick capture: `text` exactly as it was typed, blank edges aside. A block without
 * `{{content}}` gets the text below it, so nothing typed can go missing. `tags` are bare names for `{{tags}}`.
 */
export function composeCapture(text: string, pattern: string, now: Date, tags: readonly string[] = []): string {
  const withText = pattern.includes('{{content}}') ? pattern : `${pattern}\n{{content}}`;
  const block = composeEntry({ ...EMPTY_ENTRY_DRAFT, text: TEXT_MARK, tags }, withText, now);
  const typed = text.replace(/\r\n/g, '\n').replace(/^(?:[ \t]*\n)+/, '').replace(/\s+$/, '');
  return block.replaceAll(TEXT_MARK, () => typed);
}

/** `text` with `block` at its end, after one blank line; what is there stays as it is. */
export function withEntryAtEnd(text: string, block: string): string {
  const gap = text === '' || text.endsWith('\n\n') ? '' : text.endsWith('\n') ? '\n' : '\n\n';
  return `${text}${gap}${block}\n`;
}

function clean(list: readonly string[]): string[] {
  return list.map((item) => item.trim()).filter((item) => item !== '');
}
