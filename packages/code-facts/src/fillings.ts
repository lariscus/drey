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
  /** By the member of an interface: what objects put there. */
  private readonly found = new Map<ts.Node, ts.Node[]>();
  /** Objects with a value that is no plain function; their types are asked only where the name of a value matters. */
  private readonly later: ts.ObjectLiteralExpression[] = [];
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
      if (t.isObjectLiteralExpression(node)) {
        const isGiving = node.properties.some((one) => this.isGiven(one));
        const type = isGiving ? this.symbols.wantedType(node) : undefined;
        node.properties.forEach((one) => (type !== undefined && this.isGiven(one) ? this.fill(type, one) : undefined));
        if (node.properties.some((one) => this.valueOf(one) !== undefined && !this.isGiven(one))) {
          this.later.push(node);
        }
      } else if (t.isBinaryExpression(node) && node.operatorToken.kind === t.SyntaxKind.EqualsToken && t.isPropertyAccessExpression(node.left)) {
        this.set.push(node);
      }
      t.forEachChild(node, visit);
    };
    visit(source);
  }

  /** Once every file was read: the values nobody can follow, for the names somebody calls and something else was found for. */
  settle({ uses, behind }: CalledCode): void {
    const t = this.typescript;
    behind.forEach((classes, member) => classes.forEach((one) => push(this.asked, one, member)));
    this.standIns.literals.forEach(({ literal, wanted }) => literal.properties.forEach((one) => this.fill(wanted, one)));
    const names = new Set([...this.found.keys(), ...behind.keys()].flatMap((one) => (uses.has(one) ? [t.getNameOfDeclaration(one as ts.Declaration)?.getText() ?? ''] : [])));
    for (const literal of this.later) {
      const open = literal.properties.filter((one) => !this.isGiven(one) && this.valueOf(one) !== undefined && (t.isSpreadAssignment(one) || names.has(one.name!.getText())));
      const type = open.length === 0 ? undefined : this.symbols.wantedType(literal);
      open.forEach((one) => (type === undefined ? undefined : t.isSpreadAssignment(one) ? this.spread(type, one, names) : this.fill(type, one)));
    }
    for (const node of this.set) {
      const { name } = node.left as ts.PropertyAccessExpression;
      if (names.has(name.text) && !this.isNothing(node.right)) {
        this.symbols.declarationsOf(name).forEach((one) => this.put(one, node));
      }
    }
  }

  /** What stands for a name: the values of an interface's member, or the arguments given for a parameter. */
  valuesOf(node: ts.Node, { uses }: CalledCode): readonly Filling[] {
    const t = this.typescript;
    if (!t.isParameter(node)) {
      return (this.found.get(node) ?? []).map((value) => ({ value }));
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

  private fill(type: ts.Type, property: ts.ObjectLiteralElementLike): void {
    const value = this.valueOf(property);
    if (value !== undefined && !this.typescript.isSpreadAssignment(property)) {
      type.getProperty(property.name!.getText())?.declarations?.filter((one) => one !== property).forEach((one) => this.put(one, value));
    }
  }

  /** `{ ...usual, close }`: what is taken over from an object that has another type. */
  private spread(type: ts.Type, property: ts.SpreadAssignment, names: ReadonlySet<string>): void {
    const { properties } = property.parent;
    const written = new Set(properties.slice(properties.indexOf(property) + 1).flatMap(({ name }) => (name === undefined ? [] : [name.getText()])));
    const brought = this.symbols.typeOf(property.expression);
    for (const { name, declarations = [] } of type.getProperties().filter((one) => names.has(one.name) && !written.has(one.name))) {
      const own = brought.getProperty(name)?.declarations;
      // An object of the same type was filled somewhere else, and is counted there.
      if (own !== undefined && !own.some((one) => declarations.includes(one))) {
        declarations.forEach((one) => this.put(one, property));
      }
    }
  }

  private put(member: ts.Declaration, value: ts.Node): void {
    const t = this.typescript;
    if (this.symbols.fileOf(member) !== null && (t.isTypeElement(member) || t.isPropertyDeclaration(member)) && this.found.get(member)?.includes(value) !== true) {
      push(this.found, member, value);
    }
  }

  /** What a property is filled with; nothing where that cannot be a function. */
  private valueOf(property: ts.ObjectLiteralElementLike): ts.Node | undefined {
    const t = this.typescript;
    if (t.isPropertyAssignment(property)) {
      return this.isNothing(property.initializer) ? undefined : property.initializer;
    }
    return t.isShorthandPropertyAssignment(property) ? property.name : t.isAccessor(property) ? undefined : property;
  }

  private isNothing(value: ts.Expression): boolean {
    const t = this.typescript;
    const bare = this.symbols.bare(value);
    return t.isLiteralExpression(bare) || [t.SyntaxKind.NullKeyword, t.SyntaxKind.TrueKeyword, t.SyntaxKind.FalseKeyword].includes(bare.kind) || (t.isIdentifier(bare) && bare.text === 'undefined');
  }

  /** Whether a property is filled with a function; anything else is not asked for its type at once, which would take long. */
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
}
