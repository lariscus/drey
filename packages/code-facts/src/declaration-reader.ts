import type ts from 'typescript';
import type { DataTypes } from './data-types';
import type { Declaration, DeclarationKind, DeclarationPlace } from './facts';
import { firstSentence } from './first-sentence';
import { MemberReader } from './member-reader';

type Member = readonly [name: string, shape: string];

/** Reads what the exported names of a file offer, and remembers which node belongs to which name. */
export class DeclarationReader {
  readonly found: Record<string, Declaration> = {};
  /** The declaring nodes, members included, by the key `<file>::<name>`. */
  readonly keyOf = new Map<ts.Node, string>();
  /** `<file>::<name>` of what could not be read. */
  readonly failed = new Set<string>();
  readonly places: Record<string, DeclarationPlace> = {};
  private readonly printer: ts.Printer;
  private readonly inside: MemberReader;

  constructor(
    private readonly typescript: typeof ts,
    checker: Pick<ts.TypeChecker, 'getSymbolAtLocation'>,
    private readonly types: Pick<DataTypes, 'isData'>,
  ) {
    this.printer = typescript.createPrinter({ removeComments: true });
    this.inside = new MemberReader(typescript, (member) => this.isHidden(member), (name) => checker.getSymbolAtLocation(name)?.valueDeclaration);
  }

  read(source: ts.SourceFile, file: string): void {
    const listed = this.listedExports(source);
    for (const statement of source.statements) {
      const exported = this.has(statement, this.typescript.ModifierFlags.Export);
      const names = this.namesOf(statement);
      if (!exported && !names.some((name) => listed.has(name))) {
        continue;
      }
      try {
        this.statement(statement, source, file, (name) => exported || listed.has(name));
      } catch {
        names.forEach((name) => this.failed.add(`${file}::${name}`));
      }
    }
  }

  /** The names a file exports apart from their declaration: `export { a }`, `export default a`, `module.exports = { a }`. */
  private listedExports(source: ts.SourceFile): ReadonlySet<string> {
    const t = this.typescript;
    const names = source.statements.flatMap((node): (ts.Node | undefined)[] => {
      if (t.isExportDeclaration(node) && node.moduleSpecifier === undefined && node.exportClause !== undefined && t.isNamedExports(node.exportClause)) {
        return node.exportClause.elements.map(({ name, propertyName }) => propertyName ?? name);
      }
      if (t.isExportAssignment(node)) {
        return [node.expression];
      }
      const set = t.isExpressionStatement(node) && t.isBinaryExpression(node.expression) ? node.expression : null;
      if (set === null || !/^(module\.)?exports\b/.test(set.left.getText(source))) {
        return [];
      }
      return t.isObjectLiteralExpression(set.right) ? set.right.properties.map((one) => (t.isPropertyAssignment(one) ? one.initializer : one.name)) : [set.right];
    });
    return new Set(names.flatMap((name) => (name !== undefined && t.isIdentifier(name) ? [name.text] : [])));
  }

  private namesOf(node: ts.Statement): string[] {
    const t = this.typescript;
    if (t.isVariableStatement(node)) {
      return node.declarationList.declarations.flatMap(({ name }) => (t.isIdentifier(name) ? [name.text] : []));
    }
    const { name } = node as ts.Statement & { readonly name?: ts.Node };
    return [name !== undefined && t.isIdentifier(name) ? name.text : 'default'];
  }

  private statement(node: ts.Statement, source: ts.SourceFile, file: string, isExported: (name: string) => boolean): void {
    const t = this.typescript;
    if (t.isVariableStatement(node)) {
      node.declarationList.declarations.forEach((declaration) => this.variable(declaration, source, file, isExported));
    } else if (t.isFunctionDeclaration(node)) {
      this.add(node, `${file}::${node.name?.text ?? 'default'}`, 'function', [['()', this.signature(node, source)]]);
    } else if (t.isClassDeclaration(node)) {
      this.withMembers(node, `${file}::${node.name?.text ?? 'default'}`, 'class', this.classMembers(node, source));
    } else {
      this.typeStatement(node, source, file);
    }
  }

  /** What only the types know, an enum and what lies in a namespace. */
  private typeStatement(node: ts.Statement, source: ts.SourceFile, file: string): void {
    const t = this.typescript;
    if (t.isInterfaceDeclaration(node)) {
      this.withMembers(node, `${file}::${node.name.text}`, 'interface', this.typeMembers(node.members, source, node.heritageClauses));
    } else if (t.isTypeAliasDeclaration(node)) {
      const members = t.isTypeLiteralNode(node.type) ? this.typeMembers(node.type.members, source) : [['=', this.print(node.type, source)] as const];
      this.add(node, `${file}::${node.name.text}`, 'type', members);
    } else if (t.isEnumDeclaration(node)) {
      this.add(node, `${file}::${node.name.text}`, 'enum', node.members.map((member) => [member.name.getText(source), member.initializer === undefined ? '' : this.print(member.initializer, source)] as const));
    } else if (t.isModuleDeclaration(node) && node.body !== undefined && t.isModuleBlock(node.body)) {
      node.body.statements.filter((inner) => this.has(inner, t.ModifierFlags.Export)).forEach((inner) => this.statement(inner, source, file, () => true));
    }
  }

  private variable(node: ts.VariableDeclaration, source: ts.SourceFile, file: string, isExported: (name: string) => boolean): void {
    const t = this.typescript;
    if (!t.isIdentifier(node.name)) {
      node.name.elements.forEach((one) => (t.isBindingElement(one) && t.isIdentifier(one.name) ? this.add(one, `${file}::${one.name.text}`, 'const', [['()', 'const']]) : undefined));
      return;
    }
    if (!isExported(node.name.text)) {
      return;
    }
    if (node.initializer !== undefined && t.isClassExpression(node.initializer)) {
      this.withMembers(node.initializer, `${file}::${node.name.text}`, 'class', this.classMembers(node.initializer, source));
      this.keyOf.set(node, `${file}::${node.name.text}`);
      return;
    }
    const made = this.functionOf(node.initializer);
    const shape = made !== null ? this.signature(made, source) : node.type === undefined ? 'const' : this.print(node.type, source);
    this.add(node, `${file}::${node.name.text}`, made === null ? 'const' : 'function', [['()', shape]]);
  }

  private functionOf(node: ts.Expression | undefined): ts.ArrowFunction | ts.FunctionExpression | null {
    return node !== undefined && (this.typescript.isArrowFunction(node) || this.typescript.isFunctionExpression(node)) ? node : null;
  }

  private withMembers(node: ts.ClassLikeDeclaration | ts.InterfaceDeclaration, key: string, kind: DeclarationKind, members: readonly Member[]): void {
    this.add(node, key, kind, members);
    node.members.forEach((member) => this.keyOf.set(member, key));
  }

  private add(node: ts.Node, key: string, kind: DeclarationKind, members: readonly Member[]): void {
    const before = this.found[key]; // an interface or a function written in several pieces, or a value and a type of one name
    const isData = (before === undefined || before.isData === true) && (this.typescript.isInterfaceDeclaration(node) || this.typescript.isTypeAliasDeclaration(node)) && this.types.isData(node);
    this.found[key] = { kind, members: { ...before?.members, ...Object.fromEntries(members) }, ...(isData ? { isData } : {}) };
    this.keyOf.set(node, key);
    const [line, last] = [this.lineOf(node, node.getStart()), this.lineOf(node, node.end)];
    const says = firstSentence(this.typescript, node);
    this.places[key] ??= { line, lines: last - line + 1, ...(says === '' ? {} : { says }), ...(this.typescript.isClassLike(node) ? this.inside.ofClass(node) : kind === 'function' ? this.inside.ofFunction(node) : {}) };
  }

  private lineOf(node: ts.Node, at: number): number {
    return node.getSourceFile().getLineAndCharacterOfPosition(at).line + 1;
  }

  private classMembers(node: ts.ClassLikeDeclaration, source: ts.SourceFile): Member[] {
    const extended = node.heritageClauses?.map((clause) => this.print(clause, source)).join() ?? '';
    const members = node.members.flatMap((member) => this.classMember(member, source));
    return extended === '' ? members : [...members, ['extends', extended]];
  }

  private classMember(member: ts.ClassElement, source: ts.SourceFile): Member[] {
    const t = this.typescript;
    if (t.isConstructorDeclaration(member)) {
      return [['constructor()', this.signature(member, source)]];
    }
    if (member.name === undefined || this.isHidden(member)) {
      return [];
    }
    const name = member.name.getText(source);
    if (t.isMethodDeclaration(member)) {
      return [[name, this.signature(member, source)]];
    }
    if (t.isPropertyDeclaration(member)) {
      const made = this.functionOf(member.initializer);
      return [[name, made === null ? this.typed(member, source, 'prop') : this.signature(made, source)]];
    }
    return t.isAccessor(member) ? [[name, member.type === undefined ? 'prop' : this.print(member.type, source)]] : [];
  }

  private typeMembers(members: ts.NodeArray<ts.TypeElement>, source: ts.SourceFile, heritage?: ts.NodeArray<ts.HeritageClause>): Member[] {
    const t = this.typescript;
    const read = members.map((member): Member => {
      const name = member.name?.getText(source) ?? this.print(member, source);
      const shape = t.isMethodSignature(member) ? `${member.questionToken === undefined ? '' : '?'}${this.signature(member, source)}` : t.isPropertySignature(member) ? this.typed(member, source, '') : '';
      return [name, shape];
    });
    return heritage === undefined ? read : [...read, ['extends', heritage.map((clause) => this.print(clause, source)).join()]];
  }

  private typed(member: { readonly questionToken?: ts.Node; readonly type?: ts.TypeNode }, source: ts.SourceFile, without: string): string {
    return `${member.questionToken === undefined ? '' : '?'}${member.type === undefined ? without : this.print(member.type, source)}`;
  }

  /** `(a: string, b?: number): void`; a parameter with a default counts as optional, a type that is not written is `_`. */
  private signature(node: ts.SignatureDeclaration, source: ts.SourceFile): string {
    const parameters = node.parameters.map((p) => {
      const optional = p.questionToken !== undefined || p.initializer !== undefined;
      return `${p.dotDotDotToken === undefined ? '' : '...'}${p.name.getText(source)}${optional ? '?' : ''}: ${p.type === undefined ? '_' : this.print(p.type, source)}`;
    });
    return `(${parameters.join(', ')}): ${node.type === undefined ? '_' : this.print(node.type, source)}`;
  }

  private print(node: ts.Node, source: ts.SourceFile): string {
    return this.printer.printNode(this.typescript.EmitHint.Unspecified, node, source).replace(/\s+/g, ' ');
  }

  private isHidden(member: ts.ClassElement): boolean {
    const { Private, Protected } = this.typescript.ModifierFlags;
    return this.has(member, Private | Protected) || (member.name !== undefined && this.typescript.isPrivateIdentifier(member.name));
  }

  private has(node: ts.Node, flags: ts.ModifierFlags): boolean {
    return (this.typescript.getCombinedModifierFlags(node as ts.Declaration) & flags) !== 0;
  }
}
