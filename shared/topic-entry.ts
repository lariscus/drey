/**
 * What the topic page writes into the day's note: the quick note's entry block, with the topic in every section of it.
 * The page lists sections that carry the topic, so a text with headings of its own needs it once under each.
 */
import { composeCapture } from './entry-compose';
import { splitSections } from './heading-sections';
import { tagSetMatches } from './section-search';
import { extractInlineTags } from './tag-grammar';

/** The entry block of `text` for `topic` (a bare tag name). A section that names the topic by itself stays as typed. */
export function composeTopicEntry(text: string, topic: string, pattern: string, now: Date): string {
  const named = carries(composeCapture(text, '{{content}}', now), topic);
  const block = composeCapture(text, pattern, now, named ? [] : [topic]);
  return withTopicInEach(block, topic);
}

function withTopicInEach(block: string, topic: string): string {
  const lines = block.split('\n');
  const starts = splitSections(block).map(({ line }) => line - 1);
  return starts
    .map((start, i) => withTopic(lines.slice(start, starts[i + 1] ?? lines.length).join('\n'), topic))
    .join('\n');
}

/** The section with the topic as its last line; under its heading where the end is inside open code, which names no topic. */
function withTopic(section: string, topic: string): string {
  if (carries(section, topic)) {
    return section;
  }
  const [, text, gap] = /^([\s\S]*?)(\s*)$/.exec(section)!;
  const closed = `${text}\n\n#${topic}`;
  if (carries(closed, topic)) {
    return `${closed}${gap}`;
  }
  const [first = '', ...rest] = section.split('\n');
  return /^#{1,6}[ \t]/.test(first) ? [first, `#${topic}`, '', ...rest].join('\n') : [`#${topic}`, '', first, ...rest].join('\n');
}

function carries(text: string, topic: string): boolean {
  return tagSetMatches(new Set(extractInlineTags(text)), topic);
}
