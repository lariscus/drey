/**
 * Compiles Drey's sources for the packages: one output file per source file, as ES modules with source maps and types.
 * Nothing is bundled, because a file must stay ONE module: its registry, its cache and its error classes exist once,
 * whichever entry a consumer comes through.
 *
 * A path that leaves its package is written as `drey-source:<repo path>`; whoever writes the file replaces it once it
 * is known which files are entries (`crossSpecifiers`).
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { builtPath, ownerOf } from './layout.mjs';

const OPTIONS = {
  target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.ES2022,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  lib: ['lib.es2022.d.ts', 'lib.dom.d.ts', 'lib.dom.iterable.d.ts'],
  types: ['node'],
  strict: true,
  esModuleInterop: true,
  resolveJsonModule: true,
  skipLibCheck: true,
  noCheck: true, // `npm run typecheck` checks these files; here they are only written
  noEmitOnError: false,
  declaration: true,
  sourceMap: true,
  inlineSources: true,
  newLine: ts.NewLineKind.LineFeed,
};

const CROSS = /drey-source:([^'"]+)/g;

/** Compiles `roots` and what they reach. Returns repo path -> `{ js, map, types, jsNeeds, typeNeeds }`, needs as repo paths and package names. */
export function compile(repoRoot, roots) {
  const root = repoRoot.replaceAll('\\', '/');
  const options = { ...OPTIONS, paths: sourceAliases(root), outDir: `${root}/.packages`, rootDir: root };
  const host = ts.createCompilerHost(options);
  const program = ts.createProgram({ rootNames: roots.map((file) => `${root}/${file}`), options, host });
  const units = new Map();
  const unitOf = (file) => units.get(file) ?? units.set(file, { js: null, map: null, types: null, jsNeeds: new Set(), typeNeeds: new Set() }).get(file);
  const resolver = new Resolver(root, options, host);
  const write = (name, text, _bom, _error, sources) => {
    const file = sources?.[0] && repoPath(root, sources[0].fileName);
    if (file && !file.endsWith('.json')) store(unitOf(file), file, name, text.replaceAll('\r\n', '\n'));
  };
  program.emit(undefined, write, undefined, false, {
    after: [rewriter(resolver, (file) => unitOf(file).jsNeeds)],
    afterDeclarations: [rewriter(resolver, (file) => unitOf(file).typeNeeds)],
  });
  for (const file of resolver.jsonFiles) units.set(file, jsonUnit(readFileSync(`${root}/${file}`, 'utf8')));
  return units;
}

/** `text` with the places of other packages filled in by `nameOf(repo path)`. */
export function crossSpecifiers(text, nameOf) {
  return text.replace(CROSS, (_, file) => nameOf(file));
}

const repoPath = (root, file) => path.posix.relative(root, file.replaceAll('\\', '/'));

function sourceAliases(root) {
  return Object.fromEntries(['mission-ui', 'markdown-surface', 'cards', 'board-surface'].map((lib) => [`@${lib}/*`, [`${root}/libs/${lib}/src/*`]]));
}

function store(unit, file, name, text) {
  if (name.endsWith('.d.ts')) unit.types = text;
  else if (name.endsWith('.js.map')) unit.map = sourceMapOf(file, text);
  else if (name.endsWith('.js')) unit.js = text;
}

/** The map carries its source; the name tells where in Drey it comes from, not where a checkout lay. */
function sourceMapOf(file, text) {
  const map = JSON.parse(text);
  const content = map.sourcesContent.map((source) => source.replaceAll('\r\n', '\n').replace(/^\uFEFF/, ''));
  return JSON.stringify({ ...map, sourceRoot: undefined, sources: [`drey:///${file}`], sourcesContent: content });
}

/** JSON as a module: Node takes no bare JSON import, and a bundler needs no loader this way. */
function jsonUnit(text) {
  const value = JSON.parse(text);
  const type = Object.keys(value).map((key) => `  ${JSON.stringify(key)}: ${typeof value[key]};`);
  return {
    js: `export default ${JSON.stringify(value, null, 2)};\n`,
    map: null,
    types: `declare const value: {\n${type.join('\n')}\n};\nexport default value;\n`,
    jsNeeds: new Set(),
    typeNeeds: new Set(),
  };
}

class Resolver {
  jsonFiles = new Set();

  constructor(root, options, host) {
    this.root = root;
    this.options = options;
    this.host = host;
    this.cache = ts.createModuleResolutionCache(root, (name) => name, options);
  }

  /** What `specifier` in `from` means: `{ file }` in this repository or `{ name }` of a package. */
  resolve(from, specifier) {
    const found = ts.resolveModuleName(specifier, `${this.root}/${from}`, this.options, this.host, this.cache).resolvedModule;
    const file = found && !found.resolvedFileName.includes('/node_modules/') ? repoPath(this.root, found.resolvedFileName) : null;
    if (file === null || file.endsWith('.d.ts')) {
      if (specifier.startsWith('.')) throw new Error(`${from} imports ${specifier}, which is not in the repository`);
      return { name: specifier };
    }
    if (file.endsWith('.json')) this.jsonFiles.add(file);
    return { file };
  }
}

function rewriter(resolver, needsOf) {
  return (context) => (node) => {
    if (!ts.isSourceFile(node)) return node;
    const from = repoPath(resolver.root, ts.getOriginalNode(node).fileName);
    const needs = needsOf(from);
    const rewrite = (literal) => context.factory.createStringLiteral(writtenSpecifier(resolver, from, literal.text, needs), true);
    const visit = (child) => ts.visitEachChild(withSpecifier(context.factory, child, rewrite), visit, context);
    return ts.visitEachChild(node, visit, context);
  };
}

function writtenSpecifier(resolver, from, specifier, needs) {
  const { file, name } = resolver.resolve(from, specifier);
  needs.add(file ?? name);
  if (file === undefined) return name;
  if (ownerOf(file) !== ownerOf(from)) return `drey-source:${file}`;
  const relative = path.posix.relative(path.posix.dirname(builtPath(from, 'js')), builtPath(file, 'js'));
  return relative.startsWith('.') ? relative : `./${relative}`;
}

/** The node with its module name rewritten, if it has one. */
function withSpecifier(factory, node, rewrite) {
  if (ts.isImportDeclaration(node)) return factory.updateImportDeclaration(node, node.modifiers, node.importClause, rewrite(node.moduleSpecifier), node.attributes);
  if (ts.isExportDeclaration(node) && node.moduleSpecifier) return factory.updateExportDeclaration(node, node.modifiers, node.isTypeOnly, node.exportClause, rewrite(node.moduleSpecifier), node.attributes);
  if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
    return factory.updateImportTypeNode(node, factory.updateLiteralTypeNode(node.argument, rewrite(node.argument.literal)), node.attributes, node.qualifier, node.typeArguments, node.isTypeOf);
  }
  if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword && ts.isStringLiteralLike(node.arguments[0])) {
    return factory.updateCallExpression(node, node.expression, node.typeArguments, [rewrite(node.arguments[0]), ...node.arguments.slice(1)]);
  }
  return node;
}

/** Whether a source file is there at all: a root that was moved is named instead of failing inside the compiler. */
export function assertSources(repoRoot, files) {
  const gone = files.filter((file) => !existsSync(path.join(repoRoot, file)));
  if (gone.length > 0) throw new Error(`these files of the packages are gone: ${gone.join(', ')}`);
}
