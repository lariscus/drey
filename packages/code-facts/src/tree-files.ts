/** Which files of a tree the facts are read from. Paths are relative to the tree, with `/`. */

/** Folders at the top that hold no product code. */
const NOT_PRODUCT = new Set(['e2e', 'test', 'tests', 'test-support', '__tests__', 'scripts', 'tools', 'docs', 'specs', 'dist', 'build', 'out', 'coverage', 'examples']);
const CODE = /\.[cm]?[jt]sx?$/;
/** Some systems tell `a.TS` from `a.ts`, and the compiler reads only the second. */
const CODE_IN_ANY_CASE = /\.[cm]?[jt]sx?$/i;
/** Signs the facts are written with: a file with one of them in its name is named as not read. */
const ODD_NAME = /[>\p{Cc}]|::/u;
const DECLARATIONS = /\.d\.[cm]?ts$/;
const SKIPPED = /\.process\.[cm]?[jt]sx?$|(^|\/)(testing|dist|node_modules|sample)\/|\.min\.js$/;
/** The settings of a tool; one below `src/` belongs to the product (`app.config.ts`). */
const TOOL_SETTINGS = /^(?!(.*\/)?src\/).*([\w-]\.config|\.eslintrc)\.[cm]?[jt]s$/;
/** Tests and what they need: never part of an architecture. */
const TESTS = /\.(spec|test|fake|fixture|spec-support|stories)\.\w+$|^tests?\/|(^|\/)(e2e|test-support|fixtures|__tests__|__mocks__)\//;
/** Code no compiler here reads. */
const OTHER_CODE = /\.(vue|svelte|astro|py|go|rs|java|kt|kts|scala|cs|fs|vb|c|h|cc|cpp|cxx|hpp|m|mm|swift|rb|php|pl|lua|dart|ex|exs|erl|hs|clj|sql|proto|graphql|sh|bash|ps1|psm1|bat|cmd)$/i;
const INSTALLED_OR_BUILT = /(^|\/)(node_modules|dist|coverage)\//;
const INSTALLED = /(^|\/)node_modules\//;

/** A test, or what only tests need. */
export const isTestFile = (path: string): boolean => TESTS.test(path);

/** A file of the product's own TypeScript or JavaScript. */
export function isProductFile(path: string): boolean {
  const top = path.split('/')[0] ?? '';
  return CODE.test(path) && !ODD_NAME.test(path) && !DECLARATIONS.test(path) && !TESTS.test(path) && !SKIPPED.test(path) && !TOOL_SETTINGS.test(path) && !top.startsWith('.') && !NOT_PRODUCT.has(top);
}

/** TypeScript or JavaScript that is not read, tests included. An import of the product that leads there is a gap. */
export const isExcludedCode = (path: string): boolean => CODE_IN_ANY_CASE.test(path) && !isWanted(path);

/** Code beside the tests that is not read: of another language, installed or built, or in a folder that holds no product code as a rule. */
export function isUnreadCode(path: string): boolean {
  const code = CODE_IN_ANY_CASE.test(path) || OTHER_CODE.test(path) || path.endsWith('/'); // `/`: a repository inside this one
  return code && !isProductFile(path) && (INSTALLED.test(path) || !TESTS.test(path)) && !isLintRuleFile(path);
}

/**
 * Unread code that is no part of the product by its place or its kind: a folder without product code at the top, the
 * settings of a tool, and types alone. Whether the product takes something from there is not known here.
 */
export function isBesideProduct(path: string): boolean {
  const top = path.split('/')[0] ?? '';
  return isUnreadCode(path) && (NOT_PRODUCT.has(top) || top.startsWith('.') || TOOL_SETTINGS.test(path) || DECLARATIONS.test(path));
}

/** Unread code where product code lies: what a reading has to name as left out. */
export function isUnreadProductCode(path: string): boolean {
  const top = path.split('/')[0] ?? '';
  return (OTHER_CODE.test(path) || path.endsWith('/')) && isUnreadCode(path) && !INSTALLED_OR_BUILT.test(path) && !top.startsWith('.') && !NOT_PRODUCT.has(top);
}

/** Declarations of modules the product's own code imports; those of the tests say what only the tests see. */
export const isAmbientFile = (path: string): boolean => /\.d\.ts$/.test(path) && !isTestFile(path) && !/(^|\/)(node_modules|dist)\//.test(path);
export const isPackageFile = (path: string): boolean => /(^|\/)package\.json$/.test(path) && !/(^|\/)(node_modules|dist|fixtures|sample)\//.test(path);
/** The settings that name import paths, in any folder. */
export const isSettingsFile = (path: string): boolean => /(^|\/)[tj]sconfig[\w.-]*\.json$/.test(path) && !INSTALLED_OR_BUILT.test(path);

export const PARTS_FILE = 'docs/architecture/parts-of-code.yaml';
export const CYCLES_FILE = 'scripts/cycles-baseline.json';
export const isDecisionFile = (path: string): boolean => /(^|\/)(\d+_architecture_decisions|adrs?|decisions)\/\d[^/]*\.md$/i.test(path);
export const isFixedRulesFile = (path: string): boolean => /^(CLAUDE|AGENTS)\.md$/.test(path);
export const isLintRuleFile = (path: string): boolean => /^(eslint\.[\w-]*\.?[cm]?js|eslint\.config\.\w+|\.eslintrc[\w.]*|scripts\/eslint-[\w-]*rule\.\w+)$/.test(path);
/** Any Markdown under `specs/`: which of it describes a format is said by the parts file or by its name (`part-map.ts`). */
export const isSpecFile = (path: string): boolean => /^specs\/.*\.md$/.test(path);

const WANTED: readonly ((path: string) => boolean)[] = [isProductFile, isAmbientFile, isPackageFile, isSettingsFile, isDecisionFile, isFixedRulesFile, isLintRuleFile, isSpecFile];

/** Everything the reading of a tree needs; nothing else leaves git. */
export const isWanted = (path: string): boolean => path === PARTS_FILE || path === CYCLES_FILE || WANTED.some((is) => is(path));
