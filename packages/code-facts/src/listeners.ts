import type ts from 'typescript';
import type { AnyCall, CodeSymbols } from './code-symbols';
import type { Listening } from './facts';
import type { CalledCode } from './fillings';
import type { HandedOver } from './handed-over';
import type { MemberNames } from './member-names';

const MOST_SEEN = 12;
/** What puts a function into a list, a set or a map. */
const KEEPS = /^(push|unshift|add|set)$/;

/**
 * Finds who is called back: a function is handed to a member, that member puts it into a list of a class, and another
 * member of this class goes through the same list and calls what is in it.
 */
export class Listeners {
  private readonly readers = new Map<ts.Node, readonly ts.Node[]>();

  constructor(
    private readonly typescript: typeof ts,
    private readonly symbols: CodeSymbols,
    private readonly names: MemberNames,
    private readonly handed: HandedOver,
  ) {}

  factsOf(code: CalledCode): readonly Listening[] {
    const found: Listening[] = [];
    for (const [member, uses] of code.uses) {
      const given = uses.flatMap(({ call }) => (call === null ? [] : [{ call, at: this.givenAt(call) }])).filter(({ at }) => at >= 0);
      const [first] = given;
      const lists = first === undefined ? [] : [...new Set(this.listsOf(member, first.at, code))];
      for (const { key, member: calls } of lists.flatMap((list) => this.readersOf(list)).flatMap((one) => this.names.of(one) ?? [])) {
        if (calls !== null) {
          const places = given.map(({ call }) => this.names.placeOf(call)).sort((a, b) => (a.file === b.file ? a.line - b.line : a.file < b.file ? -1 : 1));
          found.push({ by: this.writtenAs(member), key, member: calls, places });
        }
      }
    }
    return found.sort((a, b) => (`${a.key}|${a.by}` < `${b.key}|${b.by}` ? -1 : 1));
  }

  /** Which argument of a call is a function. */
  private givenAt(call: AnyCall): number {
    const t = this.typescript;
    return (call.arguments ?? []).findIndex((one) => {
      const node = this.symbols.bare(one);
      return t.isArrowFunction(node) || t.isFunctionExpression(node) || (t.isIdentifier(node) && this.symbols.declarationsOf(node).some((declared) => this.symbols.isFunction(declared)));
    });
  }

  /** The fields into which a member puts what it is given at one place. */
  private listsOf(member: ts.Node, given: number, code: CalledCode, seen = new Set<ts.Node>()): readonly ts.Node[] {
    const t = this.typescript;
    if (seen.size > MOST_SEEN || seen.has(member)) {
      return [];
    }
    seen.add(member);
    return this.handed.bodiesOf(member, code).flatMap((body) => {
      const parameter = body.parameters[given];
      const isIt = (node: ts.Expression): boolean => t.isIdentifier(node) && this.symbols.declarationsOf(node)[0] === parameter;
      return parameter === undefined || body.body === undefined ? [] : this.callsIn(body.body).flatMap((call) => {
        const at = (call.arguments ?? []).findIndex(isIt);
        const callee = this.symbols.bare(call.expression);
        if (at < 0) {
          return [];
        }
        if (t.isPropertyAccessExpression(callee) && KEEPS.test(callee.name.text) && t.isPropertyAccessExpression(callee.expression)) {
          return this.symbols.declarationsOf(callee.expression.name).filter((one) => t.isPropertyDeclaration(one));
        }
        const name = this.symbols.calledName(call);
        return name === null ? [] : this.symbols.declarationsOf(name).flatMap((next) => this.listsOf(next, at, code, seen));
      });
    });
  }

  private callsIn(node: ts.Node): readonly AnyCall[] {
    const t = this.typescript;
    const found: AnyCall[] = [];
    const visit = (one: ts.Node): void => {
      if (t.isCallExpression(one) || t.isNewExpression(one)) {
        found.push(one);
      }
      t.forEachChild(one, visit);
    };
    visit(node);
    return found;
  }

  /** The members of the same class that go through a list and call what is in it. */
  private readersOf(list: ts.Node): readonly ts.Node[] {
    const t = this.typescript;
    const known = this.readers.get(list);
    if (known !== undefined || !t.isClassLike(list.parent)) {
      return known ?? [];
    }
    const found = list.parent.members.filter((member) => this.goesThrough(member, list));
    this.readers.set(list, found);
    return found;
  }

  private goesThrough(node: ts.Node, list: ts.Node): boolean {
    const t = this.typescript;
    if (t.isForOfStatement(node) && this.mentions(node.expression, list) && t.isVariableDeclarationList(node.initializer)) {
      const [each] = node.initializer.declarations;
      return each !== undefined && this.isCalled(each.name, node.statement);
    }
    if (t.isCallExpression(node) && this.isForEach(node, list)) {
      return true;
    }
    return t.forEachChild(node, (child) => this.goesThrough(child, list) || undefined) ?? false;
  }

  /** `this.hooks.forEach((hook) => hook())` */
  private isForEach({ expression, arguments: [given] }: ts.CallExpression, list: ts.Node): boolean {
    const t = this.typescript;
    if (!t.isPropertyAccessExpression(expression) || expression.name.text !== 'forEach' || !this.mentions(expression.expression, list) || given === undefined) {
      return false;
    }
    const [each] = t.isArrowFunction(given) || t.isFunctionExpression(given) ? given.parameters : [];
    return each !== undefined && this.isCalled(each.name, (given as ts.ArrowFunction).body);
  }

  private isCalled(name: ts.BindingName, within: ts.Node): boolean {
    const t = this.typescript;
    const own = new Set<ts.Node>([name.parent, ...(t.isIdentifier(name) ? [] : name.elements)]);
    return this.callsIn(within).some((call) => {
      const callee = this.symbols.bare(call.expression);
      return t.isIdentifier(callee) && own.has(this.symbols.symbolOf(callee) ?? callee);
    });
  }

  private mentions(node: ts.Node, list: ts.Node): boolean {
    const t = this.typescript;
    return (t.isPropertyAccessExpression(node) && this.symbols.declarationsOf(node.name).includes(list as ts.Declaration)) || (t.forEachChild(node, (child) => this.mentions(child, list) || undefined) ?? false);
  }

  /** `save.onNoteSaved` for a member of `readonly save: { onNoteSaved(…): … }`. */
  private writtenAs(member: ts.Node): string {
    const t = this.typescript;
    const own = t.getNameOfDeclaration(member as ts.Declaration)?.getText() ?? '';
    const holder = member.parent?.parent;
    return holder !== undefined && t.isPropertySignature(holder) ? `${holder.name.getText()}.${own}` : own;
  }
}
