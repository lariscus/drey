#!/usr/bin/env node
/**
 * `node scripts/arch-docs.mjs <check|draw|pages|changed>` -- guards `docs/architecture/` against going stale.
 *
 *   check            every named file, folder and component exists, every link and anchor hits, every page
 *                    is reachable and tied to the code (by the names in its text or by its section
 *                    "## In the code"), no em dash, every decision (ADR) is named with a link to its file, every
 *                    picture is drawn from its text; exit 1 on any finding
 *   draw             draws every building block picture (`<name>.blocks` as `<name>.svg`) anew
 *   pages <path>...  the pages that a code path concerns: the most specific entry wins
 *   changed <base>   the same for every product file changed since base, grouped by page
 *
 * The format of the section is described in `arch-docs-core.mjs`, the names in `arch-docs-names.mjs`.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { drawPictures } from './arch-blocks.mjs';
import { check } from './arch-docs-check.mjs';
import { concernedSince, pageEntries, pagesOf } from './arch-docs-pages.mjs';
import { treeOf } from './arch-docs-tree.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const USAGE = 'usage: arch-docs.mjs <check | draw | pages <path>... | changed <base>>';

function runCheck() {
  const findings = check(root);
  for (const f of findings) console.log(`${f.page}:${f.line}: ${f.text}`);
  console.log(findings.length ? `arch-docs: ${findings.length} finding(s)` : 'arch-docs: ok');
  return findings.length ? 1 : 0;
}

function runDraw() {
  const changed = drawPictures(treeOf(root));
  console.log(changed.length ? changed.join('\n') : 'arch-docs: every picture is up to date');
  return 0;
}

function runPages(paths) {
  const named = pageEntries(root);
  for (const given of paths) {
    const file = path.relative(root, path.resolve(given)).split(path.sep).join('/');
    const pages = pagesOf(named, file);
    console.log(`${file}\n${pages.length ? pages.map((p) => `  ${p}`).join('\n') : '  no page names it'}`);
  }
  return 0;
}

function runChanged(base) {
  const { pages, unnamed } = concernedSince(root, base);
  for (const p of pages) console.log(`${p.page}${p.changed ? '  (changed)' : ''}\n${p.files.map((f) => `  ${f}`).join('\n')}`);
  if (unnamed.length) console.log(`no page names\n${unnamed.map((f) => `  ${f}`).join('\n')}`);
  if (!pages.length && !unnamed.length) console.log(`no product file changed since ${base}`);
  return 0;
}

try {
  const [command, ...args] = process.argv.slice(2);
  if (command === 'check' && !args.length) process.exitCode = runCheck();
  else if (command === 'draw' && !args.length) process.exitCode = runDraw();
  else if (command === 'pages' && args.length) process.exitCode = runPages(args);
  else if (command === 'changed' && args.length === 1) process.exitCode = runChanged(args[0]);
  else {
    console.error(USAGE);
    process.exitCode = 2;
  }
} catch (error) {
  console.error(`arch-docs: ${error.message}`);
  process.exitCode = 2;
}
