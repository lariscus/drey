/** `arch-docs.mjs check`: every finding of the documentation tree as `{ page, line, text }`. */
import path from 'node:path';
import { blocksFindings } from './arch-blocks.mjs';
import { anchorsOf, hasSection, linksOf, sectionOf, unlinkedDecisions } from './arch-docs-core.mjs';
import { codeOf, elsewhereFindings, nameFindings, namesElsewhere } from './arch-docs-names.mjs';
import { DOCS, pageNames, ROOT_PAGE, treeOf } from './arch-docs-tree.mjs';

/** Documents outside the tree whose links into it are checked too. */
const OUTSIDE_LINKERS = ['README.md', 'CONTRIBUTING.md', 'SECURITY.md'];
const EM_DASH = String.fromCharCode(0x2014);

const targetOf = (page, link) => (link.path ? path.posix.normalize(path.posix.join(path.posix.dirname(page), link.path)).replace(/\/$/, '') : page);

function linkFindings(tree, page, links) {
  const findings = [];
  for (const link of links) {
    const target = targetOf(page, link);
    const written = `${link.path}${link.anchor ? `#${link.anchor}` : ''}`;
    if (!tree.exists(target)) findings.push({ page, line: link.line, text: `broken link ${written}: no ${target}` });
    else if (link.anchor && target.endsWith('.md') && !anchorsOf(tree.read(target)).has(link.anchor)) {
      findings.push({ page, line: link.line, text: `broken link ${written}: ${target} has no such heading` });
    }
  }
  return findings;
}

function hasWord(text, name) {
  const word = name.replace(/\$/g, '\\$');
  return new RegExp(`(?<![\\w$])${word}(?![\\w$])`).test(text);
}

function rowFindings(tree, page, row) {
  const findings = [];
  const files = [];
  for (const entry of row.paths) {
    const found = tree.filesOf(entry);
    if (!found.length) findings.push({ page, line: row.line, text: `no such ${entry.endsWith('/') ? 'folder' : 'file'}: ${entry}` });
    files.push(...found);
  }
  if (!files.length) return findings;
  for (const name of row.names) {
    if (!files.some((file) => hasWord(tree.read(file), name))) findings.push({ page, line: row.line, text: `\`${name}\` is in none of the row's files` });
  }
  return findings;
}

function pageFindings(tree, code, elsewhere, page) {
  const text = tree.read(page);
  const section = hasSection(text) ? sectionOf(text) : { rows: [], problems: nameFindings(text, code, elsewhere) };
  const dashes = text.split('\n').flatMap((line, i) => (line.includes(EM_DASH) ? [{ page, line: i + 1, text: 'em dash' }] : []));
  return [
    ...section.problems.map((p) => ({ page, ...p })),
    ...section.rows.flatMap((row) => rowFindings(tree, page, row)),
    ...linkFindings(tree, page, linksOf(text)),
    ...unlinkedDecisions(text).map(({ line, name }) => ({ page, line, text: `${name} is not a link to its file` })),
    ...dashes,
  ];
}

/** The pages no chain of links from the root page leads to. */
function unreachable(tree, pages) {
  const seen = new Set();
  const queue = pages.includes(ROOT_PAGE) ? [ROOT_PAGE] : [];
  while (queue.length) {
    const page = queue.pop();
    if (seen.has(page)) continue;
    seen.add(page);
    queue.push(...linksOf(tree.read(page)).map((link) => targetOf(page, link)).filter((target) => pages.includes(target)));
  }
  return pages.filter((page) => !seen.has(page)).map((page) => ({ page, line: 1, text: `not reachable from ${ROOT_PAGE}` }));
}

export function check(root) {
  const tree = treeOf(root);
  const pages = pageNames(root);
  const code = codeOf(tree);
  const elsewhere = namesElsewhere(tree);
  if (!pages.length) return [{ page: ROOT_PAGE, line: 1, text: 'no architecture documentation found' }];
  const outside = OUTSIDE_LINKERS.filter((file) => tree.isFile(file)).flatMap((file) =>
    linkFindings(tree, file, linksOf(tree.read(file)).filter((link) => targetOf(file, link).startsWith(`${DOCS}/`))),
  );
  return [...pages.flatMap((page) => pageFindings(tree, code, elsewhere, page)), ...elsewhereFindings(tree, code, pages), ...unreachable(tree, pages), ...blocksFindings(tree), ...outside];
}
