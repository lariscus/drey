import type ts from 'typescript';
import type { Use } from './call-reader';
import type { CodeSymbols } from './code-symbols';
import { push } from './push';
import type { StandIns } from './stand-ins';

/** Who calls what, and which class stands behind which interface. */
export interface CalledCode {
  readonly uses: ReadonlyMap<ts.Node, readonly Use[]>;
  readonly behind: ReadonlyMap<ts.Node, ReadonlySet<ts.Node>>;
}

/** What stands in the place of a name; `isOpen`: nobody can follow it, and it can be any function. */
export interface Filling {
  readonly value: ts.Node;
  readonly isOpen?: true;
}

/**
 * What is put where a name only stands for a function: into a member of an interface, as in `new Writer({ replace: writeFile })`,
 * or for a parameter, as in `watch(() => store.close())`. A value nobody can follow is kept too: it is one more that can be meant.
 */
export class Fillings {
  /** By the member: what objects have there, and what is set later. */
  private readonly found = new Map<ts.Node, ts.Node[]>();
  private readonly set: ts.BinaryExpression[] = [];
  /** By the member of a class: the members of the interfaces it answers for. */
  private readonly asked = new Map<ts.Node, ts.Node[]>();

  constructor(
    private readonly typescript: typeof ts,
    private readonly symbols: CodeSymbols,
    private readonly standIns: StandIns,
  ) {}

  get members(): readonly ts.Node[] {
    return [...this.found.keys()];
  }

  read(source: ts.SourceFile): void {
    const t = this.typescript;
    const visit = (node: ts.Node): void => {
      if (t.isBinaryExpression(node) && node.operatorToken.kind === t.SyntaxKind.EqualsToken && t.isPropertyAccessExpression(node.left)) {
        this.set.push(node);
      }
      t.forEachChild(node, visit);
    };
    visit(source);
  }

  /** Once every file was read. */
  settle({ behind }: CalledCode): void {
    behind.forEach((classes, member) => classes.forEach((one) => push(this.asked, one, member)));
    this.standIns.filled.forEach((elements, member) => elements.forEach((one) => this.put(member, this.valueOf(one))));
    for (const node of this.set) {
      this.symbols.declarationsOf((node.left as ts.PropertyAccessExpression).name).forEach((one) => this.put(one, this.isNothing(node.right) ? undefined : node));
    }
  }

  /** What stands for a name: the values of an interface's member, or the arguments given for a parameter. */
  valuesOf(node: ts.Node, { uses }: CalledCode): readonly Filling[] {
    const t = this.typescript;
    if (!t.isParameter(node)) {
      const { passed, open } = this.standIns;
      const all = [node, ...(passed.get(node) ?? [])];
      const unknown = all.map((one) => open.get(one)).find((one) => one !== undefined);
      return [...all.flatMap((one) => this.found.get(one) ?? []).map((value) => ({ value })), ...(unknown === undefined ? [] : [{ value: unknown, isOpen: true as const }])];
    }
    const called = node.dotDotDotToken === undefined ? this.symbols.holderOf(node.parent) : null;
    const at = node.parent.parameters.indexOf(node);
    const given = (called === null ? [] : this.calledAs(called)).flatMap((one) => uses.get(one) ?? []).flatMap(({ at: name, call }): readonly Filling[] => {
      const before = call?.arguments?.slice(0, at + 1) ?? [];
      const isOpen = call === null || before.some((one) => t.isSpreadElement(one));
      return isOpen ? [{ value: name, isOpen }] : before.length > at && !this.isNothing(before[at]!) ? [{ value: before[at]! }] : [];
    });
    return node.initializer === undefined || given.length === 0 ? given : [...given, { value: node.initializer }];
  }

  /** The names a function is called by: its own, those of the interfaces it answers for, for a constructor the classes that only take it over. */
  private calledAs(called: ts.Node): readonly ts.Node[] {
    const t = this.typescript;
    const heirs = (node: ts.Node): readonly ts.Node[] =>
      (this.standIns.heirs.get(node) ?? []).filter((one) => !one.members.some((member) => t.isConstructorDeclaration(member))).flatMap((one) => [one, ...heirs(one)]);
    return [called, ...(this.asked.get(called) ?? []), ...(t.isClassLike(called) ? heirs(called) : [])];
  }

  private put(member: ts.Node, value: ts.Node | undefined): void {
    if (value !== undefined && this.symbols.fileOf(member) !== null && this.found.get(member)?.includes(value) !== true) {
      push(this.found, member, value);
    }
  }

  /** What a property is filled with; nothing where that cannot be a function. */
  private valueOf(property: ts.Node): ts.Node | undefined {
    const t = this.typescript;
    if (t.isPropertyAssignment(property)) {
      return this.isNothing(property.initializer) ? undefined : property.initializer;
    }
    return t.isShorthandPropertyAssignment(property) ? property.name : property;
  }

  private isNothing(value: ts.Expression): boolean {
    const t = this.typescript;
    const bare = this.symbols.bare(value);
    return t.isLiteralExpression(bare) || [t.SyntaxKind.NullKeyword, t.SyntaxKind.TrueKeyword, t.SyntaxKind.FalseKeyword].includes(bare.kind) || (t.isIdentifier(bare) && bare.text === 'undefined');
  }
}
