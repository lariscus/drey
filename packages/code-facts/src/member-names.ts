import type ts from 'typescript';
import { splitKey, type CodePlace } from './facts';

/** A member as the facts call it. `member` null = it is hidden. */
export interface MemberName {
  /** `<file>::<name>` */
  readonly key: string;
  readonly member: string | null;
}

/** Tells for a node of the code which exported name and which member of it that is. */
export class MemberNames {
  constructor(
    private readonly typescript: typeof ts,
    /** The nodes `DeclarationReader` kept. */
    private readonly keyOf: ReadonlyMap<ts.Node, string>,
    private readonly files: ReadonlyMap<ts.SourceFile, string>,
  ) {}

  /** The member a declaration stands for; null = no exported name has it. */
  of(node: ts.Node): MemberName | null {
    const t = this.typescript;
    const key = this.keyOf.get(node);
    if (key !== undefined) {
      if (t.isClassElement(node) || t.isTypeElement(node)) {
        return { key, member: this.memberText(node) };
      }
      return { key, member: this.isClass(node) ? 'constructor()' : '()' };
    }
    const owner = this.ownerOf(node);
    const outer = owner === null ? undefined : this.keyOf.get(owner);
    return outer === undefined ? null : { key: outer, member: this.memberText(node as ts.NamedDeclaration) };
  }

  /** Where a node stands. */
  placeOf(node: ts.Node): CodePlace {
    const source = node.getSourceFile();
    const at = { file: this.files.get(source) ?? '', line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1 };
    let own: string | undefined;
    for (let outer = node.parent; outer !== undefined; outer = outer.parent) {
      const found = this.of(outer);
      if (found !== null) {
        return { ...at, name: splitKey(found.key).name, ...this.within(outer, found.member) };
      }
      own = this.ownName(outer) ?? own;
    }
    return { ...at, name: null, member: null, ...(own === undefined ? {} : { inside: own }) };
  }

  private within(node: ts.Node, member: string | null): Pick<CodePlace, 'member' | 'inside'> {
    if (member !== null || this.isNoMember(node)) {
      return { member: this.isNoMember(node) ? null : member };
    }
    const inside = this.typescript.getNameOfDeclaration(node as ts.Declaration)?.getText();
    return { member, ...(inside === undefined ? {} : { inside }) };
  }

  /** The name of a function or class that its file keeps to itself. */
  private ownName(node: ts.Node): string | undefined {
    const t = this.typescript;
    return t.isFunctionDeclaration(node) || t.isClassDeclaration(node) || (t.isVariableDeclaration(node) && !this.isNoMember(node)) ? node.name?.getText() : undefined;
  }

  /** Code of a class outside its members, and what works out the value of a constant. */
  private isNoMember(node: ts.Node): boolean {
    const t = this.typescript;
    const value = t.isVariableDeclaration(node) ? node.initializer : undefined;
    return this.isClass(node) || (value !== undefined && !t.isArrowFunction(value) && !t.isFunctionExpression(value));
  }

  private memberText(node: ts.NamedDeclaration): string | null {
    const t = this.typescript;
    if (t.isConstructorDeclaration(node)) {
      return 'constructor()';
    }
    const name = t.getNameOfDeclaration(node);
    const isHidden = name === undefined || t.isPrivateIdentifier(name) || (t.getCombinedModifierFlags(node) & (t.ModifierFlags.Private | t.ModifierFlags.Protected)) !== 0;
    return isHidden ? null : name.getText();
  }

  private isClass(node: ts.Node): boolean {
    return this.typescript.isClassLike(node) || (this.typescript.isVariableDeclaration(node) && node.initializer !== undefined && this.typescript.isClassExpression(node.initializer));
  }

  /** The declaration around a member of `type A = { … }` and of `const a = { … }`. */
  private ownerOf({ parent }: ts.Node): ts.Node | null {
    const t = this.typescript;
    if (parent === undefined || !(t.isTypeLiteralNode(parent) || t.isObjectLiteralExpression(parent))) {
      return null;
    }
    let outer = parent.parent;
    while (t.isAsExpression(outer) || t.isSatisfiesExpression(outer) || t.isParenthesizedExpression(outer)) {
      outer = outer.parent;
    }
    return t.isTypeAliasDeclaration(outer) || t.isVariableDeclaration(outer) ? outer : null;
  }
}
