import type ts from 'typescript';
import type { Use } from './call-reader';
import type { CodeSymbols } from './code-symbols';

/** So many functions that hand a name on are followed. */
const MOST_STEPS = 4;

/** The names a channel can have at one place, each where it is written, and the places that leave it open. */
export interface FoundNames {
  readonly names: readonly { readonly name: string; readonly at: ts.Node }[];
  readonly open: readonly ts.Node[];
}

/** Who calls what, and which class stands behind which interface. */
export interface CalledCode {
  readonly uses: ReadonlyMap<ts.Node, readonly Use[]>;
  readonly behind: ReadonlyMap<ts.Node, ReadonlySet<ts.Node>>;
}

const joined = (all: readonly FoundNames[]): FoundNames => ({ names: all.flatMap(({ names }) => names), open: all.flatMap(({ open }) => open) });

/**
 * Finds the text of a channel's name. It has to be a constant: written there, or behind a constant's name. Where the
 * name is a parameter, the calls of that function are asked. Everything else stays open: nothing is guessed.
 */
export class ChannelNames {
  constructor(
    private readonly typescript: typeof ts,
    private readonly checker: ts.TypeChecker,
    private readonly symbols: CodeSymbols,
    private readonly code: CalledCode,
  ) {}

  of(written: ts.Expression, steps = 0): FoundNames {
    const node = this.symbols.bare(written);
    if (this.typescript.isConditionalExpression(node)) {
      return joined([this.of(node.whenTrue, steps), this.of(node.whenFalse, steps)]);
    }
    const name = this.constantOf(node);
    return name === null ? this.handedIn(node, steps) : { names: [{ name, at: node }], open: [] };
  }

  private constantOf(node: ts.Expression): string | null {
    const t = this.typescript;
    if (t.isStringLiteralLike(node)) {
      return node.text;
    }
    const type = this.checker.getTypeAtLocation(node);
    if (type.isStringLiteral()) {
      return type.value;
    }
    // `const CHANNELS = { save: 'note:save' }` without `as const`: the type is wide, the text stands there.
    const [declared] = t.isPropertyAccessExpression(node) ? this.symbols.declarationsOf(node.name) : [];
    const isWritten = declared !== undefined && t.isPropertyAssignment(declared) && t.isStringLiteralLike(declared.initializer) && this.isConstant(declared.parent);
    return isWritten ? (declared.initializer as ts.StringLiteral).text : null;
  }

  private isConstant(literal: ts.ObjectLiteralExpression): boolean {
    const variable = literal.parent;
    return this.typescript.isVariableDeclaration(variable) && (this.typescript.getCombinedNodeFlags(variable) & this.typescript.NodeFlags.Const) !== 0;
  }

  /** The name is a parameter: what the calls of the function give for it. */
  private handedIn(node: ts.Expression, steps: number): FoundNames {
    const t = this.typescript;
    const open: FoundNames = { names: [], open: [node] };
    const [parameter] = t.isIdentifier(node) ? this.symbols.declarationsOf(node) : [];
    if (parameter === undefined || !t.isParameter(parameter) || parameter.dotDotDotToken !== undefined || steps === MOST_STEPS) {
      return open;
    }
    const called = this.declaredAs(parameter.parent);
    const uses = called === null ? [] : (this.code.uses.get(called) ?? []);
    const at = parameter.parent.parameters.indexOf(parameter);
    const found = uses.map(({ call }) => {
      const given = call?.arguments?.slice(0, at + 1) ?? [];
      const own = given[at];
      return own === undefined || given.some((one) => t.isSpreadElement(one)) ? open : this.of(own, steps + 1);
    });
    return joined(uses.length === 0 || this.isCalledOtherwise(called!) ? [...found, open] : found);
  }

  /** What a call of a function names: the function, or the variable or member that holds it; null = it has no name. */
  private declaredAs(node: ts.Node): ts.Node | null {
    const t = this.typescript;
    if (t.isFunctionDeclaration(node) || t.isMethodDeclaration(node)) {
      return node;
    }
    if (t.isConstructorDeclaration(node)) {
      return node.parent;
    }
    const holder = node.parent;
    const isHeld = (t.isArrowFunction(node) || t.isFunctionExpression(node)) && (t.isVariableDeclaration(holder) || t.isPropertyDeclaration(holder) || t.isPropertyAssignment(holder));
    return isHeld ? holder : null;
  }

  /** Whether somebody may also call it through an interface; which of the classes behind it is meant, nobody knows. */
  private isCalledOtherwise(called: ts.Node): boolean {
    const isAsked = [...this.code.behind].some(([member, answering]) => answering.has(called) && this.code.uses.has(member));
    const { parent } = called;
    if (isAsked || !this.typescript.isObjectLiteralExpression(parent)) {
      return isAsked;
    }
    const name = (called as ts.NamedDeclaration).name?.getText() ?? '';
    return this.checker.getContextualType(parent)?.getProperty(name)?.declarations?.some((one) => one !== called && this.code.uses.has(one)) === true;
  }
}
