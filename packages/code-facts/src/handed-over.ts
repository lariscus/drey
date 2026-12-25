import type ts from 'typescript';
import type { CodeSymbols } from './code-symbols';
import type { CalledCode, Filling, Fillings } from './fillings';
import type { HandsOn } from './hands-on';

/** So many functions that hand a function on are followed. */
const MOST_STEPS = 4;

/** What a call of a name can reach. */
export interface Reached {
  /** The functions that were handed in under this name; without the ones that answer for an interface. */
  readonly means: ReadonlySet<ts.Node>;
  /** Everything that can be the one that is called: a body, or a value nobody can follow. */
  readonly all: ReadonlySet<ts.Node>;
}

/** Finds the functions behind a name that only stands for one. */
export class HandedOver {
  constructor(
    private readonly typescript: typeof ts,
    private readonly symbols: CodeSymbols,
    private readonly handsOn: HandsOn,
    private readonly fillings: Fillings,
  ) {}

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
      this.fillings.valuesOf(node, code).filter(({ isOpen }) => isOpen !== true).forEach(({ value }) => {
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

  /** Everything a call of a declaration can reach: its own body, the classes that answer for it, and what was put in its place. */
  reachedBy(declaration: ts.Node, code: CalledCode): Reached {
    const means = new Set<ts.Node>();
    /** Null = it is just being followed: a function that hands its own parameter on to itself brings nothing new. */
    const known = new Map<ts.Node, ReadonlySet<ts.Node> | null>();
    const follow = (node: ts.Node, steps: number): ReadonlySet<ts.Node> | null => {
      const before = known.get(node);
      if (before !== undefined || steps > MOST_STEPS) {
        return before === undefined ? new Set([node]) : before;
      }
      known.set(node, null);
      const values = this.fillings.valuesOf(node, code);
      const answering = [...(code.behind.get(node) ?? [])];
      const isOwn = this.hasBody(node) || (steps > 0 && values.length + answering.length === 0 && !this.typescript.isParameter(node));
      const own = [...(isOwn ? [node] : []), ...answering];
      (steps === 0 ? [] : own).forEach((one) => means.add(one));
      const all = new Set([...own, ...values.flatMap((value) => [...this.behindValue(value, (one) => follow(one, steps + 1))])]);
      known.set(node, all.size === 0 ? new Set([node]) : all);
      return known.get(node)!;
    };
    return { all: follow(declaration, 0)!, means };
  }

  /** A function that calls several others calls all of them: the one that leaves the most open says how many can be meant. */
  private behindValue({ value, isOpen }: Filling, follow: (declaration: ts.Node) => ReadonlySet<ts.Node> | null): ReadonlySet<ts.Node> {
    const names = isOpen === true ? [] : this.namesIn(value).map((name) => withBody(this.symbols.declarationsOf(name).filter((one) => this.symbols.fileOf(one) !== null), (one) => this.hasBody(one)));
    const followed = names.map((all) => all.map(follow));
    if (names.length === 1 && followed[0]!.length > 0 && followed[0]!.every((one) => one === null)) {
      return new Set();
    }
    const reached = followed.map((all) => new Set(all.flatMap((one) => [...(one ?? [])])));
    const most = reached.reduce((a, b) => (b.size > a.size ? b : a), new Set<ts.Node>());
    return most.size > 1 || (names.length === 1 && most.size === 1) ? most : new Set([value]);
  }

  /** Whether a declaration does something by itself, and does not only say what others have to do. */
  private hasBody(node: ts.Node): boolean {
    const t = this.typescript;
    const isAbstract = (t.getCombinedModifierFlags(node as ts.Declaration) & t.ModifierFlags.Abstract) !== 0;
    const isOnlySaid = (t.isMethodDeclaration(node) || t.isFunctionDeclaration(node)) && node.body === undefined;
    return !t.isParameter(node) && !t.isTypeElement(node) && !isAbstract && !isOnlySaid;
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

/** Of a function that is written in several shapes only the one that does something. */
function withBody(all: readonly ts.Declaration[], hasBody: (one: ts.Declaration) => boolean): readonly ts.Declaration[] {
  const doing = all.filter(hasBody);
  return doing.length > 0 && all.length > 1 ? doing : all;
}
