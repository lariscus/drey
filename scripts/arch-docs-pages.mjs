/**
 * Which pages a code path concerns (`arch-docs.mjs pages` and `changed`), and the answers a block gives for
 * the pages it did not change (`land-block.mjs gate`).
 */
import { spawnSync } from 'node:child_process';
import { hasSection, sectionOf } from './arch-docs-core.mjs';
import { codeOf, filesNamedIn } from './arch-docs-names.mjs';
import { globRegExp, pageNames, treeOf } from './arch-docs-tree.mjs';

/** Specs, tests, test helpers, documentation and agent or CI configuration: no change there concerns a page. */
const NOT_PRODUCT = [
  /\.(spec|test)\.[^/]+$/, /\.(fake|fixture|spec-support)\.[^/]+$/, /(^|\/)(tests?|testing|test-support|test-files)\//,
  /^(e2e|docs|specs)\//, /^\./, /-baseline\.json$/,
  // Markdown is documentation, except what is shipped as a prompt or a skill.
  /^(?!.*\/(resources|skills|prompts)\/).*\.md$/,
];

export const isProduct = (file) => !NOT_PRODUCT.some((rule) => rule.test(file));

/** Every page with the entries its section names; without one, the files that export the names in its text. */
export function pageEntries(root) {
  const tree = treeOf(root);
  const code = codeOf(tree);
  return pageNames(root).map((page) => {
    const text = tree.read(page);
    return { page, entries: hasSection(text) ? sectionOf(text).rows.flatMap((row) => row.paths) : filesNamedIn(text, code) };
  });
}

/** How specifically an entry names a file: 0 not at all, a folder by its depth, a named file above any folder. */
export function specificity(entry, file) {
  const depth = entry.split('/').filter(Boolean).length;
  if (entry === file) return 2000 + depth;
  if (entry.endsWith('/')) return file.startsWith(entry) || `${file}/` === entry ? depth : 0;
  return entry.includes('*') && globRegExp(entry).test(file) ? 1000 + depth : 0;
}

/** The pages with the most specific entry for `file`; [] when no page names it. */
export function pagesOf(named, file) {
  const scored = named.map(({ page, entries }) => ({ page, score: Math.max(0, ...entries.map((e) => specificity(e, file))) }));
  const best = Math.max(0, ...scored.map((s) => s.score));
  return best ? scored.filter((s) => s.score === best).map((s) => s.page) : [];
}

/** `{ pages: [{ page, files, changed }], unnamed }` of the changed files of a range. */
export function concerned(named, changedFiles) {
  const byPage = new Map();
  const unnamed = [];
  for (const file of changedFiles.filter(isProduct)) {
    const pages = pagesOf(named, file);
    if (!pages.length) unnamed.push(file);
    for (const page of pages) byPage.set(page, [...(byPage.get(page) ?? []), file]);
  }
  const pages = [...byPage].sort(([a], [b]) => a.localeCompare(b)).map(([page, files]) => ({ page, files, changed: changedFiles.includes(page) }));
  return { pages, unnamed };
}

/** The files changed on HEAD since it left `base`; a moved file counts at both places. */
export function changedSince(root, base) {
  const run = spawnSync('git', ['-c', 'core.quotePath=false', 'diff', '--name-only', '--no-renames', `${base}...HEAD`, '--'], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (run.status !== 0) throw new Error(`cannot list the changes since ${base}: ${run.stderr.trim()}`);
  return run.stdout.split('\n').filter(Boolean);
}

export const concernedSince = (root, base) => concerned(pageEntries(root), changedSince(root, base));

/**
 * Reads the answers file, one `<page>: <why it is still true>` per line (`#` starts a comment line).
 * `missing` are the concerned pages neither changed nor answered; an empty reason does not count.
 */
export function judgeAnswers(pages, text) {
  const reasons = new Map();
  const errors = [];
  for (const line of text.split(/\r?\n/).map((l) => l.trim())) {
    if (!line || line.startsWith('#')) continue;
    const [, page = line, reason = ''] = /^([^:]+):(.*)$/.exec(line) ?? [];
    if (!pages.some((p) => p.page === page.trim())) errors.push(`not a concerned page: ${page.trim()}`);
    else if (reason.trim()) reasons.set(page.trim(), reason.trim());
  }
  return {
    errors,
    missing: pages.filter((p) => !p.changed && !reasons.has(p.page)),
    adapted: pages.filter((p) => p.changed).map((p) => p.page),
    stayed: pages.filter((p) => !p.changed && reasons.has(p.page)).map((p) => ({ page: p.page, reason: reasons.get(p.page) })),
  };
}

/** The missing pages as lines to copy into the answers file, their changed files as comments. */
export const answerTemplate = (missing) => missing.map((p) => [...p.files.map((f) => `# ${f}`), `${p.page}: `].join('\n')).join('\n');
