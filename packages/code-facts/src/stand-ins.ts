import type ts from 'typescript';
import type { CodeSymbols } from './code-symbols';

/**
 * Which class stands behind which interface or base class: because it says so (`implements`, `extends`), or because an
 * object of it is handed over where the interface is asked for.
 */
export class StandIns {
  /** By the member of the interface: the members of the classes that answer for it. */
  readonly behind = new Map<ts.Node, Set<ts.Node>>();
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
    if (declared === undefined || !this.typescript.isClassLike(declared) || this.symbols.fileOf(declared) === null) {
      return;
    }
    const wanted = this.checker.getContextualType(node);
    if (wanted !== undefined) {
      this.pair(this.checker.getNonNullableType(wanted), given);
    }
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
