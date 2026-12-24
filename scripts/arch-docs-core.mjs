/**
 * Pure reading of an architecture page: its headings as anchors, its relative links, and the entries of its
 * "## In the code" section. No IO, so the spec pins the format.
 *
 * The section holds either the line `NO_FILES`, or tables `| Component | File |`. Before a table stands the
 * sentence that says what its paths start from:
 *
 *   Paths are from the repository root.
 *   Paths are under `base/`.
 *   Paths are under `base/`, except those that start with `a/` or `b/`: these are under `other/`.
 *   Paths are under `base/`, except those that start with `a/`: these are from the repository root.
 *
 * In a File cell a word in backticks with a `/` or a file extension is a path (a folder ends with `/`, `*`
 * stands for part of a file name); a prefix `/` means from the repository root. Every other identifier in
 * backticks, in either cell, is a component that one of the row's files must contain.
 *
 * A page may leave the section out: then the names in its text tie it to the code (`arch-docs-names.mjs`).
 */
export const SECTION = 'In the code';
export const NO_FILES = 'No files of its own: the pages below name them.';

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;
const BASE = /Paths are (?:under `([^`]+)`|from the repository root)(?:, except those that start with (.+?): these are (?:under `([^`]+)`|from the repository root))?\./;

/** The lines of a text with everything inside code fences blanked, so their content is read by no rule. */
export function proseLines(text) {
  let fence = null;
  return text.split(/\r?\n/).map((line) => {
    const mark = /^\s*(```+|~~~+)/.exec(line)?.[1];
    if (fence) {
      if (mark && mark.startsWith(fence)) fence = null;
      return '';
    }
    if (mark) fence = mark;
    return mark ? '' : line;
  });
}

/** The anchor a heading gets, the way GitHub builds it. */
export function slug(heading) {
  const plain = heading.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/<[^>]+>/g, '');
  return plain.trim().toLowerCase().replace(/[^\p{L}\p{M}\p{N}\s_-]/gu, '').replace(/\s/g, '-');
}

/** Every anchor of a page; a repeated heading gets `-1`, `-2`, ... */
export function anchorsOf(text) {
  const anchors = new Set();
  const seen = new Map();
  for (const line of proseLines(text)) {
    const heading = /^#{1,6}\s+(.*?)\s*#*\s*$/.exec(line)?.[1];
    if (heading === undefined) continue;
    const name = slug(heading);
    const count = seen.get(name) ?? 0;
    seen.set(name, count + 1);
    anchors.add(count ? `${name}-${count}` : name);
  }
  return anchors;
}

/** The relative links of a page: `{ line, path, anchor }`, `path` empty for a link into the page itself. */
export function linksOf(text) {
  const links = [];
  proseLines(text).forEach((line, index) => {
    const bare = line.replace(/`[^`]*`/g, '``');
    for (const [, target] of bare.matchAll(/\]\(<?([^()<>\s]+)>?(?:\s+"[^"]*")?\)/g)) {
      if (/^[a-z][a-z0-9+.-]*:/i.test(target)) continue;
      const [path, anchor = ''] = target.split('#');
      links.push({ line: index + 1, path: decodeURIComponent(path), anchor });
    }
  });
  return links;
}

const DECISION_LINK = /\[([^\]]*)\]\([^()\s]*\/09_architecture_decisions\/(\d{4})-[^()\s]*\)/g;

/** The decisions a page names in its prose without a link to the file of that number: `{ line, name }`. */
export function unlinkedDecisions(text) {
  return proseLines(text).flatMap((line, index) => {
    const rest = line.replace(/`[^`]*`/g, '``').replace(DECISION_LINK, (_, words, number) => words.replace(new RegExp(`\\bADR[- ]${number}\\b`, 'g'), ''));
    return [...rest.matchAll(/\bADRs?[- ]\d+/g)].map(([name]) => ({ line: index + 1, name }));
  });
}

const ticked = (cell) => [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
const isPath = (word) => word.includes('/') || /\.[A-Za-z0-9]+$/.test(word);

/** A File cell's word as a path from the repository root. */
export function resolveEntry(word, base) {
  if (word.startsWith('/')) return word.slice(1);
  return `${base.prefixes.some((p) => word.startsWith(p)) ? base.other : base.base}${word}`;
}

/** The base sentence of a line, or null. */
export function baseOf(line) {
  const found = BASE.exec(line);
  if (!found) return null;
  const [, base = '', prefixes = '', other = ''] = found;
  return { base, prefixes: ticked(prefixes), other };
}

function row(line, number, base) {
  const cells = line.split('|').slice(1, -1);
  const [component = '', files = ''] = cells;
  const words = ticked(files);
  const paths = words.filter(isPath).map((w) => resolveEntry(w, base));
  const names = [...ticked(component), ...words.filter((w) => !isPath(w))].filter((w) => IDENTIFIER.test(w));
  return { line: number, paths, names };
}

/** Whether a page has the section. */
export const hasSection = (text) => proseLines(text).some((l) => l.trim() === `## ${SECTION}`);

/** The section's rows, and what is wrong with its form: `{ rows, problems: [{ line, text }] }`. */
export function sectionOf(text) {
  const lines = proseLines(text);
  const start = lines.findIndex((l) => l.trim() === `## ${SECTION}`);
  if (start < 0) return { rows: [], problems: [{ line: 1, text: `no section "## ${SECTION}"` }] };
  const rows = [];
  const problems = [];
  let base = null;
  let inTable = false;
  let none = false;
  for (let i = start + 1; i < lines.length && !/^## /.test(lines[i]); i += 1) {
    const line = lines[i];
    none ||= line.trim() === NO_FILES;
    base = baseOf(line) ?? base;
    if (!line.startsWith('|')) {
      if (inTable) base = null;
      inTable = false;
    } else if (!inTable) {
      inTable = true;
      if (!/^\|\s*Component\s*\|\s*File\s*\|\s*$/.test(line)) problems.push({ line: i + 1, text: 'a table of the section is headed "| Component | File |"' });
      if (!base) problems.push({ line: i + 1, text: 'no "Paths are ..." sentence before this table' });
    } else if (!/^\|[\s:|-]+$/.test(line)) {
      const found = row(line, i + 1, base ?? { base: '', prefixes: [], other: '' });
      if (!found.paths.length) problems.push({ line: i + 1, text: 'this row names no file' });
      rows.push(found);
    }
  }
  if (!rows.length && !none) problems.push({ line: start + 1, text: `the section has no table and not the line "${NO_FILES}"` });
  return { rows, problems };
}
