import { foreignCode, foreignInput, isForeignFile, isForeignLeftOut } from './foreign-files';
import { isProductFolder, isProductPlace } from './product-places';

/** Which files of a tree the facts are read from. Paths are relative to the tree, with `/`. */

const CODE = /\.[cm]?[jt]sx?$/;
/** Some systems tell `a.TS` from `a.ts`, and the compiler reads only the second. */
const CODE_IN_ANY_CASE = /\.[cm]?[jt]sx?$/i;
const DECLARATIONS = /\.d\.[cm]?ts$/;
const SKIPPED = /\.process\.[cm]?[jt]sx?$|(^|\/)(testing|dist|node_modules|sample)\/|\.min\.js$/;
/** The settings of a tool; one below `src/` belongs to the product (`app.config.ts`). */
const TOOL_SETTINGS = /^(?!(.*\/)?src\/).*([\w-]\.config|\.eslintrc)\.[cm]?[jt]s$/;
/** Tests and what they need: never part of an architecture. */
const TESTS = /\.(spec|test|fake|fixture|spec-support|stories)\.\w+$|^tests?\/|(^|\/)(e2e|test-support|fixtures|__tests__|__mocks__)\//;
/** Code no compiler here reads. */
const OTHER_CODE = /\.(vue|svelte|astro|py|rs|java|kt|kts|scala|fs|razor|cshtml|xaml|vb|c|h|cc|cpp|cxx|hpp|m|mm|swift|rb|php|pl|lua|dart|ex|exs|erl|hs|clj|sql|proto|graphql|sh|bash|ps1|psm1|bat|cmd)$/i;
const INSTALLED_OR_BUILT = /(^|\/)(node_modules|dist|coverage)\//;
const INSTALLED = /(^|\/)node_modules\//;

/** A test, or what only tests need. */
export const isTestFile = (path: string): boolean => TESTS.test(path);

/** A file of the product's own TypeScript or JavaScript. */
export const isScriptFile = (path: string): boolean => CODE.test(path) && isProductPlace(path) && !DECLARATIONS.test(path) && !TESTS.test(path) && !SKIPPED.test(path) && !TOOL_SETTINGS.test(path);

/** A file of the product's own code in a language there is a reader for. */
export const isProductFile = (path: string): boolean => isScriptFile(path) || isForeignFile(path);

/** TypeScript or JavaScript that is not read, tests included. An import of the product that leads there is a gap. */
export const isExcludedCode = (path: string): boolean => CODE_IN_ANY_CASE.test(path) && !isWanted(path);

/** Code no compiler here reads, or a repository inside this one. */
const isOther = (path: string): boolean => OTHER_CODE.test(path) || isForeignLeftOut(path) || path.endsWith('/');

/** Code beside the tests that is not read: of another language, installed or built, or in a folder that holds no product code as a rule. */
export function isUnreadCode(path: string): boolean {
  const code = CODE_IN_ANY_CASE.test(path) || foreignCode(path) !== null || isOther(path);
  return code && !isProductFile(path) && (INSTALLED.test(path) || !TESTS.test(path)) && !isLintRuleFile(path);
}

/**
 * Unread code that is no part of the product by its place or its kind: a folder without product code at the top, the
 * settings of a tool, and types alone. Whether the product takes something from there is not known here.
 */
export function isBesideProduct(path: string): boolean {
  return isUnreadCode(path) && (!isProductFolder(path) || TOOL_SETTINGS.test(path) || DECLARATIONS.test(path));
}

/** Unread code where product code lies: what a reading has to name as left out. */
export const isUnreadProductCode = (path: string): boolean => isOther(path) && isUnreadCode(path) && !INSTALLED_OR_BUILT.test(path) && isProductFolder(path);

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

const WANTED: readonly ((path: string) => boolean)[] = [isProductFile, isAmbientFile, isPackageFile, isSettingsFile, isDecisionFile, isFixedRulesFile, isLintRuleFile, isSpecFile, (path) => foreignInput(path) !== null];

/** Everything the reading of a tree needs; nothing else leaves git. */
export const isWanted = (path: string): boolean => path === PARTS_FILE || path === CYCLES_FILE || WANTED.some((is) => is(path));
