import type ts from 'typescript';
import type { CodeSymbols } from './code-symbols';

const COMPARES = /^(===?|!==?|[<>]=?|in|instanceof)$/;

/** Tells what a small function does with what it is given: mostly it hands it on. */
export class HandsOn {
  constructor(
    private readonly typescript: typeof ts,
    private readonly symbols: CodeSymbols,
  ) {}

  /**
   * The names of what is called for each answer of a function, or what else stands there; a fixed answer such as `null`
   * says nothing. So all answers come from somebody else exactly when every node here is a name of his.
   */
  answersOf(given: ts.Expression): readonly ts.Node[] {
    const t = this.typescript;
    const node = this.symbols.bare(given);
    if (!t.isArrowFunction(node) && !t.isFunctionExpression(node)) {
      return [t.isPropertyAccessExpression(node) ? node.name : node];
    }
    const { body } = node;
    if (!t.isBlock(body)) {
      return this.cameFrom(body);
    }
    const answers = this.returned(body);
    const [only] = body.statements;
    return (answers.length === 0 && body.statements.length === 1 && only !== undefined && t.isExpressionStatement(only) ? [only.expression] : answers).flatMap((one) => this.cameFrom(one));
  }

  /** The names of what a function calls each time it runs: in a statement of its own, or for its answer. */
  calledBy(body: ts.ConciseBody): readonly ts.Node[] {
    const t = this.typescript;
    const run = t.isBlock(body) ? [...body.statements.flatMap((one) => (t.isExpressionStatement(one) ? [one.expression] : [])), ...this.returned(body)] : [body];
    return run.flatMap((one) => this.cameFrom(one));
  }

  private returned(body: ts.Block): readonly ts.Expression[] {
    const t = this.typescript;
    const found: ts.Expression[] = [];
    const visit = (node: ts.Node): void => {
      if (t.isReturnStatement(node) && node.expression !== undefined) {
        found.push(node.expression);
      } else if (!t.isFunctionLike(node)) {
        t.forEachChild(node, visit);
      }
    };
    visit(body);
    return found;
  }

  /** The name of what a value comes from, or what else stands there; nothing for a fixed value. */
  private cameFrom(value: ts.Expression, steps = 0): readonly ts.Node[] {
    const t = this.typescript;
    const node = this.symbols.bare(value);
    if (t.isAwaitExpression(node) || t.isVoidExpression(node)) {
      return this.cameFrom(node.expression, steps);
    }
    if (t.isConditionalExpression(node)) {
      return [node.whenTrue, node.whenFalse].flatMap((one) => this.cameFrom(one, steps));
    }
    if (t.isBinaryExpression(node)) {
      return this.ofTwo(node, steps);
    }
    const kept = t.isIdentifier(node) && steps < 2 ? this.keptIn(node) : undefined;
    if (kept !== undefined) {
      return this.cameFrom(kept, steps + 1);
    }
    return this.isFixed(node) ? [] : [t.isCallExpression(node) ? (this.symbols.calledName(node) ?? node) : node];
  }

  /** `known && store.save()`: the left side only decides. */
  private ofTwo(node: ts.BinaryExpression, steps: number): readonly ts.Node[] {
    const { SyntaxKind } = this.typescript;
    const { kind } = node.operatorToken;
    if (kind === SyntaxKind.AmpersandAmpersandToken) {
      return this.cameFrom(node.right, steps);
    }
    if (kind === SyntaxKind.BarBarToken || kind === SyntaxKind.QuestionQuestionToken) {
      return [node.left, node.right].flatMap((one) => this.cameFrom(one, steps));
    }
    return COMPARES.test(node.operatorToken.getText()) ? [] : [node];
  }

  /** What stands behind `const result = await store.save()`. */
  private keptIn(name: ts.Identifier): ts.Expression | undefined {
    const t = this.typescript;
    const [declared] = this.symbols.declarationsOf(name);
    const isConstant = declared !== undefined && t.isVariableDeclaration(declared) && (t.getCombinedNodeFlags(declared) & t.NodeFlags.Const) !== 0;
    const value = isConstant ? declared.initializer : undefined;
    return value !== undefined && t.isCallExpression(this.symbols.bare(t.isAwaitExpression(value) ? value.expression : value)) ? value : undefined;
  }

  private isFixed(node: ts.Expression): boolean {
    const t = this.typescript;
    const isEmpty = t.isArrayLiteralExpression(node) && node.elements.length === 0;
    return isEmpty || t.isLiteralExpression(node) || [t.SyntaxKind.NullKeyword, t.SyntaxKind.TrueKeyword, t.SyntaxKind.FalseKeyword].includes(node.kind) || node.getText() === 'undefined';
  }
}
