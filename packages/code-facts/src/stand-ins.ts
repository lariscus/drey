import type ts from 'typescript';
import type { CodeSymbols } from './code-symbols';
import { push } from './push';

/**
 * Which class stands behind which interface or base class: because it says so (`implements`, `extends`), or because an
 * object of it is handed over where the interface is asked for.
 */
export class StandIns {
  /** By the member of the interface: the members of the classes that answer for it. */
  readonly behind = new Map<ts.Node, Set<ts.Node>>();
  /** Object literals that are handed over under a name of their own, with the type that is asked there. */
  readonly literals: { readonly literal: ts.ObjectLiteralExpression; readonly wanted: ts.Type }[] = [];
  /** By the class: those that extend it. */
  readonly heirs = new Map<ts.Node, ts.ClassLikeDeclaration[]>();
  private readonly paired = new Map<ts.Type, Set<ts.Type>>();

  constructor(
    private readonly typescript: typeof ts,
    private readonly checker: ts.TypeChecker,
    private readonly symbols: CodeSymbols,
  ) {}

  read(source: ts.SourceFile): void {
    const t = this.typescript;
    const visit = (node: ts.Node): void => {
      if (t.isClassLike(node)) {
        const own = this.checker.getTypeAtLocation(node);
        node.heritageClauses?.flatMap(({ types }) => [...types]).forEach((type) => this.pair(this.checker.getTypeAtLocation(type), own));
        const base = node.heritageClauses?.find(({ token }) => token === t.SyntaxKind.ExtendsKeyword)?.types[0]?.expression;
        (base === undefined ? [] : this.symbols.declarationsOf(t.isPropertyAccessExpression(base) ? base.name : base)).filter((one) => t.isClassLike(one)).forEach((one) => push(this.heirs, one, node));
      } else if (this.isHandedOver(node)) {
        this.handedOver(node);
      }
      if (!t.isTypeNode(node) || t.isExpressionWithTypeArguments(node)) {
        t.forEachChild(node, visit);
      }
    };
    visit(source);
  }

  /** An object given to a call or put into another object; a new one also wherever a type is asked of it. */
  private isHandedOver(node: ts.Node): node is ts.Expression {
    const t = this.typescript;
    if (t.isNewExpression(node)) {
      return true;
    }
    if (!t.isIdentifier(node) && !t.isPropertyAccessExpression(node) && !t.isCallExpression(node) && node.kind !== t.SyntaxKind.ThisKeyword) {
      return false;
    }
    const { parent } = node;
    const isGiven = (t.isCallExpression(parent) || t.isNewExpression(parent)) && parent.expression !== node;
    return isGiven || (t.isPropertyAssignment(parent) && parent.initializer === node) || (t.isShorthandPropertyAssignment(parent) && parent.name === node);
  }

  private handedOver(node: ts.Expression): void {
    const value = this.typescript.isShorthandPropertyAssignment(node.parent) ? this.checker.getShorthandAssignmentValueSymbol(node.parent) : undefined;
    const given = this.checker.getNonNullableType(value === undefined ? this.checker.getTypeAtLocation(node) : this.checker.getTypeOfSymbolAtLocation(value, node));
    const declared = given.symbol?.valueDeclaration;
    const isLiteral = declared !== undefined && this.typescript.isObjectLiteralExpression(declared);
    if (declared === undefined || (!isLiteral && !this.typescript.isClassLike(declared)) || this.symbols.fileOf(declared) === null) {
      return;
    }
    const wanted = this.symbols.wantedType(node);
    if (wanted === undefined) {
      return;
    }
    if (isLiteral) {
      this.literals.push({ literal: declared, wanted });
    } else {
      this.pair(wanted, given);
    }
  }

  /** Once every file was read: who answers for a class answers for what that class answers for. */
  close(): void {
    const all = (member: ts.Node, seen: Set<ts.Node>): Set<ts.Node> => {
      this.behind.get(member)?.forEach((one) => (seen.has(one) ? undefined : all(one, seen.add(one))));
      return seen;
    };
    [...this.behind.keys()].map((member) => [member, all(member, new Set())] as const).forEach(([member, classes]) => {
      classes.delete(member);
      this.behind.set(member, classes);
    });
  }

  private pair(wanted: ts.Type, given: ts.Type): void {
    if (wanted.isUnion()) {
      wanted.types.forEach((one) => this.pair(one, given));
      return;
    }
    const known = this.paired.get(wanted) ?? new Set<ts.Type>();
    if (wanted === given || known.has(given)) {
      return;
    }
    this.paired.set(wanted, known.add(given));
    for (const member of this.checker.getPropertiesOfType(wanted)) {
      const own = member.declarations?.filter((one) => this.symbols.fileOf(one) !== null) ?? [];
      const answering = own.length === 0 ? [] : (given.getProperty(member.name)?.declarations ?? []);
      own.forEach((one) => answering.filter((other) => other !== one && this.typescript.isClassLike(other.parent)).forEach((other) => this.behind.set(one, (this.behind.get(one) ?? new Set<ts.Node>()).add(other))));
    }
  }
}
