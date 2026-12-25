import type ts from 'typescript';
import { calledAbilities, importedAbilities } from './abilities';
import { splitKey, type Ability, type Edge, type ImportGap } from './facts';
import { FileImports } from './file-imports';
import { LoadedNames, type Loaded } from './loaded-names';

const NAMES_KEPT = 6;

interface CountedEdge {
  runtime: number;
  types: number;
  readonly names: string[];
}

/** Where an import leads (`TreeHost`). */
export interface ImportTargets {
  fileOf(name: string, from: string): string | null;
  /** Where an import leads that leads to no file read; null = it is read, or no code of the tree. */
  gapOf(name: string, from: string): string | null;
  /** The file of the tree it leads to and that nobody read; null = none. */
  excludedAt(name: string, from: string): string | null;
}

/** The file that is read, and what its names stand for. */
interface Here {
  readonly file: string;
  readonly source: ts.SourceFile;
  readonly imports: FileImports;
}

type Kind = 'runtime' | 'types';

/** Reads one file at a time: which files it needs, whose exported names it uses, and what its code can do beyond computing. */
export class UsageReader {
  readonly abilities = new Set<string>();
  /** The imports that lead to no file read, file by file, those whose name is only known at run time included. */
  readonly lost: ImportGap[] = [];
  private readonly loaded: LoadedNames;
  private readonly users = new Map<string, Set<string>>();
  private readonly edges = new Map<string, CountedEdge>();

  constructor(
    private readonly typescript: typeof ts,
    private readonly checker: ts.TypeChecker,
    private readonly keyOf: ReadonlyMap<ts.Node, string>,
    private readonly targets: ImportTargets,
  ) {
    this.loaded = new LoadedNames(typescript, checker);
  }

  read(source: ts.SourceFile, file: string): void {
    const t = this.typescript;
    const here: Here = { file, source, imports: new FileImports(t, source) };
    const visit = (node: ts.Node): void => {
      if (t.isImportDeclaration(node)) {
        this.importOf(node, here); // the names it brings count where they are used
      } else if (t.isExportDeclaration(node)) {
        this.exportOf(node, here);
      } else {
        this.node(node, here);
        t.forEachChild(node, visit);
      }
    };
    visit(source);
  }

  usersOf(): Record<string, string[]> {
    return Object.fromEntries([...this.users].map(([key, files]) => [key, [...files]]));
  }

  edgesOf(): Record<string, Edge> {
    return Object.fromEntries(this.edges);
  }

  private node(node: ts.Node, here: Here): void {
    const t = this.typescript;
    if (t.isIdentifier(node) && !this.isDeclared(node) && !this.isInType(node)) {
      this.loads(this.loaded.ofName(node, here.source), here);
    }
    if (t.isCallExpression(node) || t.isNewExpression(node)) {
      this.can(calledAbilities(node.expression.getText(here.source).replace(/\s+/g, ''), here.source.text), here);
      this.loads(this.loaded.ofCall(node, here.source), here);
    } else if (t.isImportTypeNode(node) && t.isLiteralTypeNode(node.argument) && t.isStringLiteral(node.argument.literal)) {
      this.connect(node.argument.literal.text, here, 'types');
    } else if (t.isExternalModuleReference(node) && t.isStringLiteralLike(node.expression)) {
      this.connect(node.expression.text, here, 'runtime');
    } else if (t.isIdentifier(node) && !this.isDeclared(node)) {
      this.use(node, here);
    }
  }

  private can(abilities: readonly Ability[], { file }: Here): void {
    abilities.forEach((ability) => this.abilities.add(`${file}|${ability}`));
  }

  /** `import './x'` runs the other file; every other import is looked at for where it leads. */
  private importOf({ moduleSpecifier, importClause }: ts.ImportDeclaration, here: Here): void {
    if (this.typescript.isStringLiteral(moduleSpecifier)) {
      this.connect(moduleSpecifier.text, here, importClause === undefined ? 'runtime' : null);
    }
  }

  /** `export { a } from './x'`, `export * from './x'`, and `export { a }` of something imported. */
  private exportOf(node: ts.ExportDeclaration, here: Here): void {
    const t = this.typescript;
    const named = node.exportClause !== undefined && t.isNamedExports(node.exportClause) ? node.exportClause.elements : [];
    const from = node.moduleSpecifier !== undefined && t.isStringLiteral(node.moduleSpecifier) ? node.moduleSpecifier.text : null;
    if (from !== null) {
      this.connect(from, here, node.isTypeOnly ? 'types' : 'runtime', named.map(({ name, propertyName }) => (propertyName ?? name).text));
      const module = from.replace(/^node:/, '');
      this.can(named.flatMap(({ name, propertyName }) => importedAbilities(`${module}.${(propertyName ?? name).text}`)), here);
    }
    this.exportNames(named, here, { again: from !== null, typesOnly: node.isTypeOnly });
  }

  private exportNames(named: readonly ts.ExportSpecifier[], here: Here, { again, typesOnly }: { readonly again: boolean; readonly typesOnly: boolean }): void {
    for (const one of named) {
      const key = this.keyIn(this.checker.getExportSpecifierLocalTargetSymbol(one));
      if (key !== undefined && !again) {
        this.count(key, here, typesOnly || one.isTypeOnly ? 'types' : 'runtime');
      } else if (key !== undefined && splitKey(key).file !== here.file) {
        this.addUser(key, here.file);
      }
    }
  }

  /** What runs in a file of its own, or is loaded while the program runs. */
  private loads(loaded: Loaded | null, here: Here): void {
    if (loaded === null) {
      return;
    }
    const { as, name, written } = loaded;
    if (name === null) {
      this.lost.push({ file: here.file, name: written, to: '', computed: true });
    } else if (as === 'file') {
      this.starts(name, here);
    } else {
      this.connect(name, here, 'runtime');
      this.can(importedAbilities(name.replace(/^node:/, '')), here);
    }
  }

  /** The path of a program is meant from the file or, for a worker and a process, from the top of the project. */
  private starts(name: string, here: Here): void {
    const path = /^\.{1,2}\//.test(name) ? name : `./${name}`;
    const from = [here.file, 'top'].find((file) => this.targets.fileOf(path, file) !== null || this.targets.excludedAt(path, file) !== null);
    if (from !== undefined) {
      const to = this.targets.excludedAt(path, from);
      this.lost.push(...(to === null ? [] : [{ file: here.file, name, to }]));
      this.edgeTo(this.targets.fileOf(path, from), here, 'runtime', []);
    }
  }

  /** An import by its text: a connection to the file it leads to (null = none is made here), or one that got lost. */
  private connect(name: string, here: Here, kind: Kind | null, names: readonly string[] = []): void {
    const to = this.targets.gapOf(name, here.file);
    if (to !== null) {
      this.lost.push({ file: here.file, name, to });
    } else if (kind !== null) {
      this.edgeTo(this.targets.fileOf(name, here.file), here, kind, names);
    }
  }

  /** The name in its own declaration, not a use of it. */
  private isDeclared(node: ts.Identifier): boolean {
    const parent = node.parent as ts.Node & { readonly name?: ts.Node };
    return parent.name === node && !this.typescript.isPropertyAccessExpression(parent) && !this.typescript.isShorthandPropertyAssignment(parent);
  }

  private use(node: ts.Identifier, here: Here): void {
    const kind = this.isInType(node) ? 'types' : 'runtime';
    const imported = kind === 'types' ? null : here.imports.nameOf(node);
    if (imported !== null) {
      this.can(importedAbilities(imported), here);
    }
    const symbol = this.symbolOf(node);
    const key = this.keyIn(symbol);
    if (key !== undefined) {
      // A member is reached through a value somebody else made: nothing of its file runs because of it.
      this.count(key, here, this.isMember(symbol) ? 'types' : kind);
      return;
    }
    const from = symbol?.declarations?.map((declaration) => this.importedFrom(declaration)).find((found) => found !== null);
    if (from !== undefined) { // it is no declaration this program keeps: the file it comes from counts
      this.edgeTo(this.targets.fileOf(from, here.file), here, kind, [node.text]);
    }
  }

  private count(key: string, here: Here, kind: Kind): void {
    const { file, name } = splitKey(key);
    if (file !== here.file) {
      this.addUser(key, here.file);
      this.edgeTo(file, here, kind, [name]);
    }
  }

  private addUser(key: string, file: string): void {
    this.users.set(key, (this.users.get(key) ?? new Set<string>()).add(file));
  }

  private edgeTo(target: string | null, { file }: Here, kind: Kind, names: readonly string[]): void {
    if (target === null || target === file) {
      return;
    }
    const edge = this.edges.get(`${file}>${target}`) ?? { runtime: 0, types: 0, names: [] };
    edge[kind]++;
    edge.names.push(...names.filter((name) => !edge.names.includes(name)).slice(0, Math.max(0, NAMES_KEPT - edge.names.length)));
    this.edges.set(`${file}>${target}`, edge);
  }

  /** The kept declaration a symbol leads to, through every import and export on the way. */
  private keyIn(symbol: ts.Symbol | undefined): string | undefined {
    const end = symbol !== undefined && (symbol.flags & this.typescript.SymbolFlags.Alias) !== 0 ? this.checker.getAliasedSymbol(symbol) : symbol;
    return end?.declarations?.map((declaration) => this.keyOf.get(declaration)).find((found) => found !== undefined);
  }

  private isMember(symbol: ts.Symbol | undefined): boolean {
    const t = this.typescript;
    const declared = symbol?.declarations?.find((declaration) => this.keyOf.has(declaration));
    return declared !== undefined && (t.isClassElement(declared) || t.isTypeElement(declared));
  }

  private symbolOf(node: ts.Identifier): ts.Symbol | undefined {
    const near = this.typescript.isShorthandPropertyAssignment(node.parent) ? this.checker.getShorthandAssignmentValueSymbol(node.parent) : undefined;
    return near ?? this.checker.getSymbolAtLocation(node);
  }

  private importedFrom(declaration: ts.Declaration): string | null {
    const t = this.typescript;
    if (!t.isImportSpecifier(declaration) && !t.isImportClause(declaration) && !t.isNamespaceImport(declaration)) {
      return null;
    }
    let at: ts.Node = declaration;
    while (!t.isImportDeclaration(at) && at.parent !== undefined) {
      at = at.parent;
    }
    return t.isImportDeclaration(at) && t.isStringLiteral(at.moduleSpecifier) ? at.moduleSpecifier.text : null;
  }

  private isInType(node: ts.Node): boolean {
    const t = this.typescript;
    for (let [at, below]: [ts.Node | undefined, ts.Node] = [node, node]; at !== undefined; [at, below] = [at.parent, at]) {
      if (this.isBaseClass(at, below)) {
        return false;
      }
      if (t.isTypeNode(at) || t.isInterfaceDeclaration(at) || t.isTypeAliasDeclaration(at)) {
        return true;
      }
      if (t.isStatement(at)) {
        return false;
      }
    }
    return false;
  }

  /** `B` in `class A extends B<C>`: it stands in a type's place and is run all the same. */
  private isBaseClass(at: ts.Node, below: ts.Node): boolean {
    const t = this.typescript;
    return t.isExpressionWithTypeArguments(at) && at.expression === below && t.isHeritageClause(at.parent) && at.parent.token === t.SyntaxKind.ExtendsKeyword && t.isClassLike(at.parent.parent);
  }
}
