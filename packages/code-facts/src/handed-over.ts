import type ts from 'typescript';
import type { Use } from './call-reader';
import type { CodeSymbols } from './code-symbols';
import type { HandsOn } from './hands-on';

/** So many functions that hand a function on are followed. */
const MOST_STEPS = 4;

/** Who calls what, and which class stands behind which interface. */
export interface CalledCode {
  readonly uses: ReadonlyMap<ts.Node, readonly Use[]>;
  readonly behind: ReadonlyMap<ts.Node, ReadonlySet<ts.Node>>;
}

/** A name that stands for a function, and what is meant by it. */
export interface HandedName {
  readonly name: ts.Declaration;
  readonly means: ReadonlySet<ts.Node>;
  /** So many different functions are put there; with more than one nobody knows which one a call reaches. */
  readonly oneOf: number;
  readonly uses: readonly Use[];
}

/**
 * Finds the function behind a name that only stands for one: a member of an interface that an object fills, as in
 * `new Writer({ replace: writeFile })`, or a parameter, as in `watch(() => store.close())`.
 */
export class HandedOver {
  /** By the member of an interface: what objects put there. */
  private readonly fills = new Map<ts.Node, ts.Node[]>();

  constructor(
    private readonly typescript: typeof ts,
    private readonly checker: ts.TypeChecker,
    private readonly symbols: CodeSymbols,
    private readonly handsOn: HandsOn,
  ) {}

  read(source: ts.SourceFile): void {
    const t = this.typescript;
    const visit = (node: ts.Node): void => {
      if (t.isObjectLiteralExpression(node)) {
        this.filled(node);
      }
      t.forEachChild(node, visit);
    };
    visit(source);
  }

  /** What is meant by the uses of names that only stand for a function, asked once every file was read. */
  usesOf(code: CalledCode, held: ReadonlyMap<ts.Node, readonly Use[]>): readonly HandedName[] {
    const names = [...[...this.fills.keys()].map((name) => [name, code.uses.get(name) ?? []] as const), ...held];
    return names.filter(([, uses]) => uses.length > 0).map(([name, uses]) => ({ name: name as ts.Declaration, ...this.meantBy(name, code), uses }));
  }

  /** The functions that are written where a name is filled or handed over, and the method itself where it is one. */
  bodiesOf(declaration: ts.Node, code: CalledCode): readonly ts.FunctionLikeDeclaration[] {
    const t = this.typescript;
    const found = new Set<ts.Node>();
    const visit = (node: ts.Node, steps: number): void => {
      if (found.has(node) || steps > MOST_STEPS) {
        return;
      }
      found.add(node);
      code.behind.get(node)?.forEach((one) => visit(one, steps + 1));
      this.valuesOf(node, code).forEach((value) => {
        const bare = t.isExpression(value) ? this.symbols.bare(value) : value;
        const isWritten = t.isFunctionLike(bare);
        (isWritten ? [bare] : this.symbols.declarationsOf(t.isPropertyAccessExpression(bare) ? bare.name : bare)).forEach((one) => visit(one, steps + 1));
      });
    };
    visit(declaration, 0);
    return [...found].flatMap((node) => {
      const value = (t.isVariableDeclaration(node) || t.isPropertyDeclaration(node)) && node.initializer !== undefined ? this.symbols.bare(node.initializer) : node;
      return t.isFunctionLike(value) && 'body' in value && value.body !== undefined ? [value as ts.FunctionLikeDeclaration] : [];
    });
  }

  private filled(literal: ts.ObjectLiteralExpression): void {
    const t = this.typescript;
    const giving = literal.properties.filter((one) => this.isGiven(one));
    const wanted = giving.length === 0 ? undefined : this.checker.getContextualType(literal);
    if (wanted === undefined) {
      return;
    }
    const type = this.checker.getNonNullableType(wanted);
    for (const property of giving) {
      const members = type.getProperty(property.name!.getText())?.declarations ?? [];
      const value = t.isPropertyAssignment(property) ? property.initializer : t.isShorthandPropertyAssignment(property) ? property.name : property;
      members.filter((one) => one !== property && this.symbols.fileOf(one) !== null && (t.isTypeElement(one) || t.isPropertyDeclaration(one))).forEach((one) => push(this.fills, one, value));
    }
  }

  /** Whether a property is filled with a function; anything else is not asked for its type, which would take long. */
  private isGiven(property: ts.ObjectLiteralElementLike): boolean {
    const t = this.typescript;
    if (t.isMethodDeclaration(property)) {
      return true;
    }
    const value = t.isPropertyAssignment(property) ? this.symbols.bare(property.initializer) : t.isShorthandPropertyAssignment(property) ? property.name : undefined;
    if (value === undefined) {
      return false;
    }
    return t.isArrowFunction(value) || t.isFunctionExpression(value) || this.symbols.declarationsOf(t.isPropertyAccessExpression(value) ? value.name : value).some((one) => this.symbols.isFunction(one) || t.isParameter(one) || t.isBindingElement(one));
  }

  /** What stands for a name: the values of an interface's member, or the arguments given for a parameter. */
  private valuesOf(node: ts.Node, { uses }: CalledCode): readonly ts.Node[] {
    const t = this.typescript;
    if (!t.isParameter(node)) {
      return this.fills.get(node) ?? [];
    }
    const called = node.dotDotDotToken === undefined ? this.symbols.holderOf(node.parent) : null;
    const at = node.parent.parameters.indexOf(node);
    return (called === null ? [] : (uses.get(called) ?? [])).flatMap(({ call }) => {
      const given = call?.arguments?.slice(0, at + 1) ?? [];
      return given.length > at && !given.some((one) => t.isSpreadElement(one)) ? [given[at]!] : [];
    });
  }

  /** The declarations a name comes down to; a function written in place is what it calls each time it runs. */
  private meantBy(name: ts.Node, code: CalledCode): Pick<HandedName, 'means' | 'oneOf'> {
    const t = this.typescript;
    const seen = new Set<ts.Node>();
    const means = new Set<ts.Node>();
    let oneOf = 1;
    const visit = (node: ts.Node, steps: number): void => {
      if (seen.has(node) || steps > MOST_STEPS) {
        return;
      }
      seen.add(node);
      const values = this.valuesOf(node, code);
      if (values.length === 0 && steps > 0 && !t.isParameter(node)) {
        const classes = [...(code.behind.get(node) ?? [node])];
        classes.forEach((one) => means.add(one));
        oneOf = Math.max(oneOf, classes.length);
      }
      const reached = values.map((value) => this.namesIn(value).flatMap((at) => this.symbols.declarationsOf(at)));
      oneOf = Math.max(oneOf, differentOf(values, reached));
      reached.flat().filter((one) => this.symbols.fileOf(one) !== null).forEach((one) => visit(one, steps + 1));
    };
    visit(name, 0);
    return { means, oneOf };
  }

  private namesIn(value: ts.Node): readonly ts.Node[] {
    const t = this.typescript;
    const bare = t.isExpression(value) ? this.symbols.bare(value) : value;
    if (t.isFunctionLike(bare)) {
      const { body } = bare as ts.FunctionLikeDeclaration;
      return body === undefined ? [] : this.handsOn.calledBy(body);
    }
    return t.isIdentifier(bare) ? [bare] : t.isPropertyAccessExpression(bare) ? [bare.name] : [];
  }
}

/** How many of the values are not the same function; one that calls nothing known counts as one of its own. */
function differentOf(values: readonly ts.Node[], reached: readonly (readonly ts.Declaration[])[]): number {
  const firsts = new Set(reached.map(([first], at) => (reached[at]!.length === 1 ? first : values[at])));
  return firsts.size;
}

function push<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  map.set(key, [...(map.get(key) ?? []), value]);
}
