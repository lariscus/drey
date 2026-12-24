/** Reads the imports of a file: each site with the names it takes and whether it is there at run time. */
import { statSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const ALIASES = { '@markdown-surface/': 'libs/markdown-surface/src/', '@cards/': 'libs/cards/src/', '@board-surface/': 'libs/board-surface/src/', '@mission-ui/': 'libs/mission-ui/src/' };
const TEST_FILE = /\.(?:spec|contract|fixture|fake)\.|(?:^|\/)(?:testing|test-support|fixtures?|spec-support)\/|(?:^|\/)[\w-]*(?:spec|test)-(?:helpers?|support|rig|fixtures?)\b/;

export const isTestFile = (file) => TEST_FILE.test(file);

/** The import sites of one file, stylesheets of a component included. */
export function importsOf(file, text) {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const found = [];
  const add = (literal, names, runtime) => found.push({ specifier: literal.text, line: source.getLineAndCharacterOfPosition(literal.getStart()).line + 1, names, runtime });
  const visit = (node) => {
    const site = siteOf(node);
    if (site) add(...site);
    if (isStyleList(node)) for (const sheet of node.initializer.elements) add(sheet, null, true);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

function siteOf(node) {
  if (ts.isImportDeclaration(node)) return [node.moduleSpecifier, importedNames(node.importClause), isRuntimeImport(node.importClause)];
  if (ts.isExportDeclaration(node) && node.moduleSpecifier) {
    const named = node.exportClause && ts.isNamedExports(node.exportClause) ? node.exportClause.elements : null;
    return [node.moduleSpecifier, named?.map(sourceName) ?? null, !node.isTypeOnly && !named?.every((e) => e.isTypeOnly)];
  }
  if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) return [node.argument.literal, node.qualifier ? [leftmost(node.qualifier)] : null, false];
  if (ts.isModuleDeclaration(node) && ts.isStringLiteral(node.name)) return [node.name, null, false];
  if (ts.isCallExpression(node) && isModuleCall(node) && node.arguments[0] && ts.isStringLiteralLike(node.arguments[0])) return [node.arguments[0], null, true];
  return null;
}

const sourceName = (element) => (element.propertyName ?? element.name).text;
const leftmost = (name) => (ts.isQualifiedName(name) ? leftmost(name.left) : name.text);

function importedNames(clause) {
  if (!clause) return [];
  const named = clause.namedBindings;
  if (named && ts.isNamespaceImport(named)) return null;
  return [...(clause.name ? ['default'] : []), ...(named?.elements.map(sourceName) ?? [])];
}

function isRuntimeImport(clause) {
  if (!clause) return true;
  if (clause.isTypeOnly) return false;
  const named = clause.namedBindings;
  return Boolean(clause.name) || !named || ts.isNamespaceImport(named) || named.elements.length === 0 || named.elements.some((e) => !e.isTypeOnly);
}

/** `import()`, `require()`, and the module calls of vitest (`vi.mock`, `vi.importActual`). */
function isModuleCall({ expression }) {
  if (expression.kind === ts.SyntaxKind.ImportKeyword) return true;
  if (ts.isIdentifier(expression)) return expression.text === 'require';
  return ts.isPropertyAccessExpression(expression) && expression.expression.getText() === 'vi' && /^(?:do)?[mM]ock$|^importActual$/.test(expression.name.text);
}

const isStyleList = (node) => ts.isPropertyAssignment(node) && node.name.getText() === 'styleUrls' && ts.isArrayLiteralExpression(node.initializer);

/** The repo file a specifier means, or null for a package. A path that names nothing keeps its own name. */
export function targetOf(repoRoot, from, specifier) {
  const alias = Object.keys(ALIASES).find((prefix) => specifier.startsWith(prefix));
  if (!alias && !specifier.startsWith('.')) return null;
  const base = alias ? ALIASES[alias] + specifier.slice(alias.length) : path.posix.join(path.posix.dirname(from), specifier);
  const stem = base.replace(/\.js$/, '');
  return [base, `${stem}.ts`, `${stem}/index.ts`].find((file) => statSync(path.join(repoRoot, file), { throwIfNoEntry: false })?.isFile()) ?? base;
}
