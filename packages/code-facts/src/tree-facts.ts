import type ts from 'typescript';
import { CallReader } from './call-reader';
import { ChannelNames } from './channel-names';
import { ChannelReader } from './channel-reader';
import { ChannelSides } from './channel-sides';
import { CodeSymbols } from './code-symbols';
import { compilerOptions } from './compiler-options';
import { DataTypes } from './data-types';
import { DeclarationReader } from './declaration-reader';
import { documentFacts, packageFacts } from './document-facts';
import { FACTS_FORMAT, type ReadingGaps, type TreeFacts } from './facts';
import { Fillings } from './fillings';
import { HandedOver } from './handed-over';
import { HandsOn } from './hands-on';
import type { LibraryFiles } from './library-files';
import { Listeners } from './listeners';
import { classesWithTemplate, MemberCalls } from './member-calls';
import { MemberNames } from './member-names';
import { StandIns } from './stand-ins';
import { isAmbientFile, isScriptFile } from './tree-files';
import { TREE_ROOT, TreeHost } from './tree-host';
import { UsageReader } from './usage-reader';

/** A source tree out of memory: the text and the content id of each file, by its path. */
export interface SourceTree {
  readonly texts: ReadonlyMap<string, string>;
  readonly ids: ReadonlyMap<string, string>;
  /** The paths of code that lies in the tree and is not among the texts (`isExcludedCode`). */
  readonly excluded: readonly string[];
}

interface ReadFile {
  readonly path: string;
  readonly source: ts.SourceFile;
}

/** Who calls which member, and the channels: asked of a program whose declarations are known. */
function callFacts(typescript: typeof ts, checker: ts.TypeChecker, sources: readonly ReadFile[], { declarations, host }: { readonly declarations: DeclarationReader; readonly host: TreeHost }): Pick<TreeFacts, 'calls' | 'hiddenCalls' | 'listening' | 'channels'> & { readonly gaps: Pick<ReadingGaps, 'calls' | 'templates'> } {
  const files = new Map(sources.map(({ path, source }) => [source, path]));
  const symbols = new CodeSymbols(typescript, checker, files);
  const names = new MemberNames(typescript, declarations.keyOf, files);
  const reader = new CallReader(typescript, symbols, (module, from) => host.fileOf(module, from) !== null || host.gapOf(module, from) !== null);
  const standIns = new StandIns(typescript, checker, symbols);
  const handsOn = new HandsOn(typescript, symbols);
  const fillings = new Fillings(typescript, symbols, standIns);
  const handed = new HandedOver(typescript, symbols, handsOn, fillings);
  const channels = new ChannelReader(typescript, symbols, names, new ChannelSides(typescript, checker, symbols, { names, handsOn }));
  for (const { path, source } of sources) {
    reader.read(source, path);
    standIns.read(source);
    fillings.read(source);
    channels.read(source);
  }
  const code = { uses: reader.uses, behind: standIns.behind };
  standIns.close();
  fillings.settle(code);
  const calls = new MemberCalls(typescript, names, { reader, code, reachedBy: (declaration) => handed.reachedBy(declaration, code) });
  return {
    ...calls.usesOf(),
    channels: channels.factsOf(new ChannelNames(typescript, checker, symbols, code)),
    listening: new Listeners(typescript, symbols, names, handed).factsOf(code),
    gaps: { calls: calls.unsureOf(declarations.found), templates: classesWithTemplate(typescript, declarations.keyOf) },
  };
}

/** The end of the last line begins no new one. */
const linesIn = (source: ts.SourceFile): number => source.getLineStarts().length - (/\n$/.test(source.text) || source.text === '' ? 1 : 0);

/** Reads the facts of a tree. Nothing of the tree is run. */
export function treeFacts(typescript: typeof ts, tree: SourceTree, library: LibraryFiles): TreeFacts {
  const started = performance.now();
  const paths = [...tree.texts.keys()];
  const product = paths.filter(isScriptFile).sort();
  const options = compilerOptions(typescript);
  const host = new TreeHost(typescript, tree, library, options);
  const roots = [...product, ...paths.filter(isAmbientFile)].map((path) => `${TREE_ROOT}/${path}`);
  const program = typescript.createProgram(roots, options, host.host);
  const sources = product.map((path) => {
    const source = program.getSourceFile(`${TREE_ROOT}/${path}`);
    if (source === undefined) {
      throw new Error('the compiler left out a file');
    }
    return { path, source };
  });
  const checker = program.getTypeChecker();
  const declarations = new DeclarationReader(typescript, checker, new DataTypes(typescript, checker));
  sources.forEach(({ path, source }) => declarations.read(source, path));
  const usage = new UsageReader(typescript, checker, declarations.keyOf, host);
  sources.forEach(({ path, source }) => usage.read(source, path));
  const { calls, hiddenCalls, listening, channels, gaps } = callFacts(typescript, checker, sources, { declarations, host });
  const broken = sources.filter(({ source }) => program.getSyntacticDiagnostics(source).length > 0).map(({ path }) => path);
  return {
    format: FACTS_FORMAT,
    typescript: typescript.version,
    files: Object.fromEntries(product.map((path) => [path, tree.ids.get(path) ?? ''])),
    lines: Object.fromEntries(sources.map(({ path, source }) => [path, linesIn(source)])),
    declarations: declarations.found,
    users: usage.usersOf(),
    edges: usage.edgesOf(),
    calls,
    hiddenCalls,
    places: declarations.places,
    listening,
    channels,
    abilities: [...usage.abilities].sort(),
    packages: packageFacts(tree.texts),
    documents: documentFacts(tree.texts, tree.ids),
    gaps: { imports: usage.lost, files: broken, names: [...declarations.failed].sort(), notSought: {}, ...gaps },
    cost: { ms: Math.round(performance.now() - started), mb: Math.round(process.memoryUsage().rss / 1e6) },
  };
}
