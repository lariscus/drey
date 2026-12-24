import type ts from 'typescript';
import { compilerOptions } from './compiler-options';
import { DeclarationReader } from './declaration-reader';
import { documentFacts, packageFacts } from './document-facts';
import { FACTS_FORMAT, type TreeFacts } from './facts';
import type { LibraryFiles } from './library-files';
import { isAmbientFile, isProductFile } from './tree-files';
import { TREE_ROOT, TreeHost } from './tree-host';
import { UsageReader } from './usage-reader';

/** A source tree out of memory: the text and the content id of each file, by its path. */
export interface SourceTree {
  readonly texts: ReadonlyMap<string, string>;
  readonly ids: ReadonlyMap<string, string>;
}

/** Reads the facts of a tree. Nothing of the tree is run. */
export function treeFacts(typescript: typeof ts, tree: SourceTree, library: LibraryFiles): TreeFacts {
  const started = performance.now();
  const paths = [...tree.texts.keys()];
  const product = paths.filter(isProductFile).sort();
  const options = compilerOptions(typescript);
  const host = new TreeHost(typescript, tree.texts, library, options);
  const roots = [...product, ...paths.filter(isAmbientFile)].map((path) => `${TREE_ROOT}/${path}`);
  const program = typescript.createProgram(roots, options, host.host);
  const sources = product.map((path) => {
    const source = program.getSourceFile(`${TREE_ROOT}/${path}`);
    if (source === undefined) {
      throw new Error('the compiler left out a file');
    }
    return { path, source };
  });
  const declarations = new DeclarationReader(typescript);
  sources.forEach(({ path, source }) => declarations.read(source, path));
  const usage = new UsageReader(typescript, program.getTypeChecker(), declarations.keyOf, host);
  sources.forEach(({ path, source }) => usage.read(source, path));
  const broken = sources.filter(({ source }) => program.getSyntacticDiagnostics(source).length > 0).map(({ path }) => path);
  return {
    format: FACTS_FORMAT,
    typescript: typescript.version,
    files: Object.fromEntries(product.map((path) => [path, tree.ids.get(path) ?? ''])),
    declarations: declarations.found,
    users: usage.usersOf(),
    edges: usage.edgesOf(),
    abilities: [...usage.abilities].sort(),
    packages: packageFacts(tree.texts),
    documents: documentFacts(tree.texts, tree.ids),
    gaps: { imports: [...usage.lost].sort(), files: [...new Set([...broken, ...usage.computed])].sort(), names: [...declarations.failed].sort() },
    cost: { ms: Math.round(performance.now() - started), mb: Math.round(process.memoryUsage().rss / 1e6) },
  };
}
