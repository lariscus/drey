import type ts from 'typescript';
import type { CodeSymbols } from './code-symbols';
import { push } from './push';
import { TypePairs } from './type-pairs';

/**
 * Which class stands behind which interface or base class: because it says so (`implements`, `extends`), or because an
 * object of it is used somewhere as the other type. Where that is does not matter: at every expression the compiler is
 * asked which type is wanted there.
 */
export class StandIns {
  /** By the member of the interface: the members of the classes that answer for it. */
  readonly behind = new Map<ts.Node, Set<ts.Node>>();
  /** By the member of the interface: the members of other interfaces whose objects are used as this one. */
  readonly passed = new Map<ts.Node, Set<ts.Node>>();
  /** By the member: a place where a value of an unknown type is used as the one that has it. */
  readonly open = new Map<ts.Node, ts.Node>();
  /** By the member: what object literals that are used as its type have there. */
  readonly filled = new Map<ts.Node, readonly ts.Node[]>();
  /** By the class: those that extend it. */
  readonly heirs = new Map<ts.Node, ts.ClassLikeDeclaration[]>();
  /** By the member that is asked for: those that can be meant. */
  private readonly from = new Map<ts.Node, Set<ts.Node>>();
  private readonly pairs: TypePairs;

  constructor(
    private readonly typescript: typeof ts,
    private readonly checker: ts.TypeChecker,
    private readonly symbols: CodeSymbols,
  ) {
    this.pairs = new TypePairs(typescript, checker, symbols, {
      member: (asked, given) => void this.from.set(asked, (this.from.get(asked) ?? new Set<ts.Node>()).add(given)),
      open: (asked, at) => void (this.open.has(asked) || this.open.set(asked, at)),
    });
  }

  read(source: ts.SourceFile): void {
    const t = this.typescript;
    const visit = (node: ts.Node): void => {
      if (t.isClassLike(node)) {
        this.inherited(node);
      } else if (t.isFunctionLike(node)) {
        this.claimed(node);
      }
      if (t.isExpression(node)) {
        this.used(node);
      }
      if (!t.isTypeNode(node) || t.isExpressionWithTypeArguments(node)) {
        t.forEachChild(node, visit);
      }
    };
    visit(source);
  }

  private inherited(node: ts.ClassLikeDeclaration): void {
    const t = this.typescript;
    const own = this.checker.getTypeAtLocation(node);
    node.heritageClauses?.flatMap(({ types }) => [...types]).forEach((type) => this.pairs.add(this.checker.getTypeAtLocation(type), own, type));
    const base = node.heritageClauses?.find(({ token }) => token === t.SyntaxKind.ExtendsKeyword)?.types[0]?.expression;
    (base === undefined ? [] : this.symbols.declarationsOf(t.isPropertyAccessExpression(base) ? base.name : base)).filter((one) => t.isClassLike(one)).forEach((one) => push(this.heirs, one, node));
  }

  /** `(x: unknown): x is Port`: from there on the value has the type, whatever it was. */
  private claimed({ type }: ts.SignatureDeclaration): void {
    const t = this.typescript;
    if (type !== undefined && t.isTypePredicateNode(type) && type.type !== undefined) {
      const parameter = this.symbols.symbolOf(type.parameterName);
      const given = parameter === undefined ? undefined : this.checker.getTypeAtLocation(parameter);
      if (given !== undefined) {
        this.pairs.add(this.checker.getTypeFromTypeNode(type.type), given, type);
      }
    }
  }

  /** An expression of one type where another one is wanted. */
  private used(node: ts.Expression): void {
    const wanted = this.symbols.wantedType(node) ?? this.checker.getContextualType(node);
    if (wanted === undefined || this.pairs.isPlain(wanted)) {
      return;
    }
    const value = this.typescript.isShorthandPropertyAssignment(node.parent) ? this.checker.getShorthandAssignmentValueSymbol(node.parent) : undefined;
    const given = this.symbols.injectedType(node) ?? (value === undefined ? this.checker.getTypeAtLocation(node) : this.checker.getTypeOfSymbolAtLocation(value, node));
    this.pairs.add(wanted, given, node);
    const asked = this.genericParameter(node);
    if (asked !== undefined) {
      this.pairs.add(asked, given, node);
    }
  }

  /** The type a generic function writes for its parameter: `T extends Port`, where the compiler already says `Cloud`. */
  private genericParameter(node: ts.Expression): ts.Type | undefined {
    const t = this.typescript;
    const call = node.parent;
    if ((!t.isCallExpression(call) && !t.isNewExpression(call)) || call.expression === node) {
      return undefined;
    }
    const parameters = this.checker.getResolvedSignature(call)?.declaration?.parameters ?? [];
    const at = call.arguments?.indexOf(node) ?? -1;
    const parameter = parameters[at] ?? parameters.at(-1);
    return parameter === undefined || this.symbols.fileOf(parameter) === null ? undefined : this.checker.getTypeAtLocation(parameter);
  }

  /** Once every file was read: who answers for a class answers for what that class answers for. */
  close(): void {
    const all = (member: ts.Node, seen: Set<ts.Node>): Set<ts.Node> => {
      this.from.get(member)?.forEach((one) => (seen.has(one) ? undefined : all(one, seen.add(one))));
      return seen;
    };
    for (const member of this.from.keys()) {
      const found = [...all(member, new Set())].filter((one) => one !== member && this.symbols.fileOf(one) !== null);
      const classes = found.filter((one) => this.typescript.isClassLike(one.parent));
      const others = found.filter((one) => this.typescript.isTypeElement(one));
      if (classes.length > 0) {
        this.behind.set(member, new Set(classes));
      }
      if (others.length > 0) {
        this.passed.set(member, new Set(others));
      }
      this.filled.set(member, found.filter((one) => !this.typescript.isClassLike(one.parent) && !this.typescript.isTypeElement(one)));
    }
  }
}
