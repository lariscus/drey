/**
 * What an architecture page without the section "## In the code" names: its own text carries the real names
 * of the code, in backticks, so no list of files has to be kept beside it.
 *
 * - `PaneService`, `PaneService.open`, `openFile`, `CLAMP_TABLE`: a name that product code exports ties the
 *   page to the files that export it. Only names with a capital inside count (`openFile`, not `mount`).
 * - A type name (`PaneService`) that occurs nowhere in the code is a finding: it was renamed or removed.
 *   A line with `⚠ planned` names types that are still to be built and is left out.
 * - `arch-docs-elsewhere.json` lists the types of another repository the pages speak of. Nothing here can check them, so
 *   the list only shrinks: a name no page uses any more, or one this code has, is a finding.
 */
import { hasSection, proseLines } from './arch-docs-core.mjs';

export const ELSEWHERE = 'scripts/arch-docs-elsewhere.json';
const CODE_ROOTS = ['apps/', 'electron/', 'libs/', 'packages/', 'plugins/', 'scripts/', 'shared/', 'src/'];
const CODE_FILE = /\.(ts|mjs|cjs|js)$/;
const NOT_CODE = /\.(spec|test|fake|fixture|spec-support|d)\.[^/]+$/;
const EXPORTED = /^export (?:default )?(?:(?:abstract|async|declare) )*(?:class|function\*?|const|let|interface|type|enum) ([A-Za-z_$][\w$]*)/gm;
const NAME = /^([A-Za-z_$][\w$]*)(?:\.[\w$]+)*(?:\([^)]*\))?$/;
const TYPE_NAME = /^[A-Z][a-z0-9]+(?:[A-Z][A-Za-z0-9]*)+$/;
const PLANNED = '⚠ planned';

const hasInnerCapital = (name) => /[a-z0-9][A-Z]/.test(name) || /^[A-Z][A-Z0-9]*_[A-Z0-9_]+$/.test(name);

/** The names in backticks a page may take from the code: `{ line, name, isType }`, each name once. */
export function codeNamesOf(text) {
  const names = new Map();
  proseLines(text).forEach((line, index) => {
    if (line.includes(PLANNED)) return;
    for (const [, word] of line.matchAll(/`([^`]+)`/g)) {
      const name = NAME.exec(word)?.[1];
      if (name && hasInnerCapital(name) && !names.has(name)) names.set(name, { line: index + 1, name, isType: TYPE_NAME.test(name) });
    }
  });
  return [...names.values()];
}

/** Reads the product code once, when a page first asks: the files that export a name, and whether a word occurs. */
export function codeOf(tree) {
  let sources = null;
  let exported = null;
  /** What `contains` found: the pages name the same types again and again, and a search reads all the code. */
  const found = new Map();
  const load = () => {
    if (sources) return;
    sources = CODE_ROOTS.flatMap((dir) => tree.filesOf(dir)).filter((f) => CODE_FILE.test(f) && !NOT_CODE.test(f)).map((file) => ({ file, text: tree.read(file) }));
    exported = new Map();
    for (const { file, text } of sources) {
      for (const [, name] of text.matchAll(EXPORTED)) exported.set(name, [...(exported.get(name) ?? []), file]);
    }
  };
  return {
    filesExporting(name) {
      load();
      return [...new Set(exported.get(name) ?? [])];
    },
    contains(name) {
      load();
      if (exported.has(name)) return true;
      if (!found.has(name)) {
        const word = new RegExp(`(?<![\\w$])${name.replace(/\$/g, '\\$')}(?![\\w$])`);
        found.set(name, sources.some(({ text }) => text.includes(name) && word.test(text)));
      }
      return found.get(name);
    },
  };
}

/** The files a page without the section is tied to. */
export const filesNamedIn = (text, code) => [...new Set(codeNamesOf(text).flatMap(({ name }) => code.filesExporting(name)))].sort();

/** What is wrong with the names of a page without the section: `[{ line, text }]`; [] for a page that has it. */
export function nameFindings(text, code, elsewhere = []) {
  if (hasSection(text)) return [];
  const gone = codeNamesOf(text).filter(({ name, isType }) => isType && !code.contains(name) && !elsewhere.includes(name));
  const findings = gone.map(({ line, name }) => ({ line, text: `\`${name}\` is nowhere in the code` }));
  if (!filesNamedIn(text, code).length) findings.push({ line: 1, text: 'names nothing the code exports, and has no section "## In the code"' });
  return findings;
}

export const namesElsewhere = (tree) => (tree.isFile(ELSEWHERE) ? JSON.parse(tree.read(ELSEWHERE)) : []);

/** The names of the list that do not belong on it: `[{ page, line, text }]`. */
export function elsewhereFindings(tree, code, pages) {
  const used = new Set(pages.map((page) => tree.read(page)).filter((text) => !hasSection(text)).flatMap(codeNamesOf).map(({ name }) => name));
  return namesElsewhere(tree)
    .filter((name) => !used.has(name) || code.contains(name))
    .map((name) => ({ page: ELSEWHERE, line: 1, text: `\`${name}\` ${used.has(name) ? 'is in the code here' : 'is on no page'}: take it off the list` }));
}
