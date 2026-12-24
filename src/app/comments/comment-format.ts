/**
 * How a comment card shows time and text (boards *Comments*, *Comment
 * states*): a relative age for the recent past ("now", "40 min", "1 h",
 * "1 d"), a date and time from the second day on; the text plain, links clickable
 * (ADR-0113 — plain text, not Markdown).
 */

/** Which catalog phrase an age reads as, and its count. */
export type CommentAge =
  | { readonly kind: 'now' }
  | { readonly kind: 'minutes' | 'hours' | 'days'; readonly count: number }
  | { readonly kind: 'date'; readonly date: Date };

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** The age of an RFC 3339 timestamp at `now`; `null` for a timestamp that does not parse. */
export function commentAge(timestamp: string, now: number): CommentAge | null {
  const at = Date.parse(timestamp);
  if (Number.isNaN(at)) {
    return null;
  }
  const age = Math.max(0, now - at);
  if (age < MINUTE) {
    return { kind: 'now' };
  }
  if (age < HOUR) {
    return { kind: 'minutes', count: Math.floor(age / MINUTE) };
  }
  if (age < DAY) {
    return { kind: 'hours', count: Math.floor(age / HOUR) };
  }
  if (age < 2 * DAY) {
    return { kind: 'days', count: Math.floor(age / DAY) };
  }
  return { kind: 'date', date: new Date(at) };
}

/** A run of a comment's text: plain, or a link. */
export interface TextSegment {
  readonly text: string;
  readonly href?: string;
}

const LINK = /\bhttps?:\/\/[^\s<>"')\]]+[^\s<>"')\].,;:!?]/g;

/** Splits plain text into plain runs and `http(s)` links. */
export function linkSegments(text: string): TextSegment[] {
  const out: TextSegment[] = [];
  let last = 0;
  for (const match of text.matchAll(LINK)) {
    const at = match.index ?? 0;
    if (at > last) {
      out.push({ text: text.slice(last, at) });
    }
    out.push({ text: match[0], href: match[0] });
    last = at + match[0].length;
  }
  if (last < text.length) {
    out.push({ text: text.slice(last) });
  }
  return out;
}
