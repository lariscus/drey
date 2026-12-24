/**
 * Pure tag/section helpers the task scanner builds on: heading sections,
 * inline tag extraction and nested-tag matching. Self-contained copies of
 * the same routines the Tags plugin ships (ADR-0044: plugins are
 * self-contained — no cross-plugin imports), so a task's section tags are
 * the exact unit the tag search reports on.
 */
import { fencedLineFlags } from '../../../shared/markdown/fences.js';
import { blankCode } from '../../../shared/tag-grammar.js';


/** Splits a Markdown body into heading-delimited sections. */
export interface Section {
  heading: string;
  level: number;
  line: number;
  text: string;
}

const HEADING = /^(#{1,6})[ \t]+(.+?)[ \t]*#*[ \t]*$/;

export function splitSections(body: string): Section[] {
  const lines = body.split(/\r?\n/);
  const sections: Section[] = [];
  let heading = '';
  let level = 0;
  let startLine = 1;
  let buf: string[] = [];
  const fenced = fencedLineFlags(lines);

  const flush = (): void => {
    const text = buf.join('\n').replace(/^\s+|\s+$/g, '');
    if (level === 0 && text === '') {
      return;
    }
    sections.push({ heading, level, line: startLine, text });
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const m = fenced[i] ? null : HEADING.exec(line);
    if (m) {
      flush();
      heading = m[2];
      level = m[1].length;
      startLine = i + 1;
      buf = [];
    } else {
      buf.push(line);
    }
  }
  flush();

  return sections;
}

const RESERVED = new Set(['task']);
const TAG_HEAD = String.raw`\p{L}[\p{L}\p{N}_-]*`;
const TAG_TAIL = String.raw`[\p{L}\p{N}_-]+`;
const INLINE_TAG = new RegExp(String.raw`(?:^|\s)#(${TAG_HEAD}(?:/${TAG_TAIL})*)`, 'gu');

/** The inline tags in `body`, lower-cased, in order; a repeated tag is repeated. */
export function extractInlineTags(body: string): string[] {
  const out: string[] = [];
  const scannable = blankCode(body);
  for (const match of scannable.matchAll(INLINE_TAG)) {
    const tag = match[1].toLowerCase();
    if (RESERVED.has(tag.split('/', 1)[0])) {
      continue;
    }
    out.push(tag);
  }
  return out;
}

/** Exact match, or `wanted` is a parent of a nested tag (`project` ← `project/x`). */
export function tagSetMatches(tags: ReadonlySet<string>, wanted: string): boolean {
  if (tags.has(wanted)) {
    return true;
  }
  const prefix = `${wanted}/`;
  for (const t of tags) {
    if (t.startsWith(prefix)) {
      return true;
    }
  }
  return false;
}
