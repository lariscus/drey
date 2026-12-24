// The graph and the rings of `check-cycles.mjs` (D-198). Pure apart from the TypeScript compiler
// reading the given files; the CLI does the file listing, the baseline file and the exit code.
//
// What counts as an edge is decided by what a runtime LOAD-ORDER cycle is: module A, while its
// top-level code runs, loads B, and B (directly or through others) loads A again at its own top
// level, so it meets a half-initialised A (an `undefined` class in an Angular `imports` array).
// So an edge is a load the importer performs while it is itself being loaded:
//   - a static `import` with at least one value name, `import '…'` (side effect), `export … from`
//     (a barrel), `import x = require('…')`, and a `require('…')` call outside any function body;
//   - not `import type` / `export type`, not a clause whose every name is `type`-marked or resolves
//     to an interface or type alias (both compilers erase it), not a `require()` inside a function
//     (it runs only when called), and not a dynamic `import()`: it is asynchronous, so the importer
//     has finished loading before the imported module is evaluated, and it cannot close a ring.
import path from 'node:path';
import ts from 'typescript';

/** A repo-relative, `/`-separated key for an absolute or relative file name. */
export function keyOf(rootDir, fileName) {
  return path.relative(rootDir, path.resolve(rootDir, fileName)).replaceAll('\\', '/');
}

/** Compiler options for the walk: the repo's path aliases resolve like the builds resolve them. */
function compilerOptions(rootDir, paths) {
  return {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.CommonJS,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    esModuleInterop: true,
    noLib: true, // what a name is, a type or a value, is asked of the repo's own files
    types: [],
    ...(paths ? { baseUrl: rootDir, paths } : {}),
  };
}

/** True when the clause loads nothing at runtime: `import type`, or only type names. */
function typeOnlyClause(clause, checker) {
  if (clause.isTypeOnly) return true;
  const names = [];
  if (clause.name) names.push(clause.name);
  const bindings = clause.namedBindings;
  if (bindings && ts.isNamespaceImport(bindings)) names.push(bindings.name);
  if (bindings && ts.isNamedImports(bindings)) {
    for (const el of bindings.elements) if (!el.isTypeOnly) names.push(el.name);
    if (bindings.elements.length > 0 && names.length === 0) return true;
  }
  return names.length > 0 && names.every((name) => isTypeSymbol(checker, name));
}

function isTypeSymbol(checker, name) {
  const symbol = checker.getSymbolAtLocation(name);
  if (!symbol) return false; // unresolvable: a value, conservatively
  const target = symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
  return (target.flags & ts.SymbolFlags.Value) === 0;
}

/** True when an `export … from` re-exports types only. */
function typeOnlyExport(statement) {
  if (statement.isTypeOnly) return true;
  const clause = statement.exportClause;
  return !!clause && ts.isNamedExports(clause) && clause.elements.length > 0 && clause.elements.every((el) => el.isTypeOnly);
}

/** The specifiers of `require('…')` calls the module runs while it loads (outside function bodies). */
function loadTimeRequires(sourceFile) {
  const found = [];
  const walk = (node) => {
    if (ts.isFunctionLike(node) && node.body) return;
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'require') {
      const [arg] = node.arguments;
      if (arg && ts.isStringLiteralLike(arg)) found.push(arg.text);
    }
    ts.forEachChild(node, walk);
  };
  ts.forEachChild(sourceFile, walk);
  return found;
}

/** The module specifiers of one file that load at runtime, by the rules of the header. */
export function runtimeSpecifiers(sourceFile, checker) {
  const specs = [];
  for (const statement of sourceFile.statements) {
    if (ts.isImportDeclaration(statement)) {
      const clause = statement.importClause;
      if (!clause || !typeOnlyClause(clause, checker)) specs.push(statement.moduleSpecifier.text);
    } else if (ts.isExportDeclaration(statement) && statement.moduleSpecifier) {
      if (!typeOnlyExport(statement)) specs.push(statement.moduleSpecifier.text);
    } else if (ts.isImportEqualsDeclaration(statement) && !statement.isTypeOnly) {
      const ref = statement.moduleReference;
      if (ts.isExternalModuleReference(ref) && ts.isStringLiteralLike(ref.expression)) specs.push(ref.expression.text);
    }
  }
  return [...specs, ...loadTimeRequires(sourceFile)];
}

/**
 * The runtime graph over `files` (repo-relative or absolute): a Map from each file's key to the
 * keys of the files of the set it loads. Every name is keyed the same way, so an edge always
 * reaches its node (D-198: targets once came back absolute against relative keys).
 */
export function runtimeGraph({ rootDir, files, paths }) {
  const options = compilerOptions(rootDir, paths);
  const absolute = files.map((f) => path.resolve(rootDir, f));
  const program = ts.createProgram(absolute, options);
  const checker = program.getTypeChecker();
  const cache = ts.createModuleResolutionCache(rootDir, (s) => s, options);
  const graph = new Map(absolute.map((f) => [keyOf(rootDir, f), []]));
  for (const file of absolute) {
    const sourceFile = program.getSourceFile(file);
    if (!sourceFile) continue;
    const targets = new Set();
    for (const spec of runtimeSpecifiers(sourceFile, checker)) {
      const resolved = ts.resolveModuleName(spec, file, options, ts.sys, cache).resolvedModule;
      if (!resolved || resolved.isExternalLibraryImport) continue;
      const key = keyOf(rootDir, resolved.resolvedFileName);
      if (graph.has(key)) targets.add(key);
    }
    graph.set(keyOf(rootDir, file), [...targets].sort());
  }
  return graph;
}
