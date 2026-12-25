import type ts from 'typescript';
import type { DeclarationPlace, MemberPlace } from './facts';
import { firstSentence } from './first-sentence';

type FunctionLike = ts.FunctionDeclaration | ts.ArrowFunction | ts.FunctionExpression;
type Within = Pick<DeclarationPlace, 'members' | 'calls'>;

/** Reads what an exported class or function consists of: its members or the helpers it calls, and which of them calls which. */
export class MemberReader {
  /** By file: the functions it keeps to itself. */
  private readonly helpers = new Map<ts.SourceFile, ReadonlyMap<string, ts.Node>>();

  constructor(
    private readonly typescript: typeof ts,
    private readonly isHidden: (member: ts.ClassElement) => boolean,
    /** Where a name is declared: a parameter can have the name of a function of the file. */
    private readonly declaredAt: (name: ts.Identifier) => ts.Node | undefined,
  ) {}

  ofClass(node: ts.ClassLikeDeclaration): Within {
    const t = this.typescript;
    const members = node.members.flatMap((member) => {
      const name = t.isConstructorDeclaration(member) ? 'constructor()' : member.name?.getText();
      return name === undefined ? [] : [{ name, member, does: this.doesOf(member) }];
    });
    const working = new Set(members.flatMap(({ name, does }) => (does === undefined ? [] : [name])));
    const called = (call: ts.CallExpression): string | null =>
      t.isPropertyAccessExpression(call.expression) && call.expression.expression.kind === t.SyntaxKind.ThisKeyword && working.has(call.expression.name.text) ? call.expression.name.text : null;
    return {
      members: Object.fromEntries(
        members.map(({ name, member, does }): [string, MemberPlace] => [
          name,
          { ...this.placeOf(member, member.name ?? member), ...(this.isHidden(member) ? { hidden: true } : {}), ...(does === undefined ? {} : { does, ...this.callsIn(member, called) }) },
        ]),
      ),
    };
  }

  /** The functions of its file that nobody else can name, as far as this one comes to them. */
  ofFunction(node: ts.Node): Within {
    const helpers = this.helpersOf(node.getSourceFile());
    const called = (call: ts.CallExpression): string | null => {
      const name = this.typescript.isIdentifier(call.expression) ? call.expression : null;
      return name !== null && helpers.has(name.text) && this.declaredAt(name) === helpers.get(name.text) ? name.text : null;
    };
    const own = this.callsIn(node, called);
    const members: Record<string, MemberPlace> = {};
    const next = Object.keys(own.calls ?? {});
    for (let name = next.shift(); name !== undefined; name = next.shift()) {
      const helper = helpers.get(name)!;
      if (!Object.hasOwn(members, name)) {
        const { calls } = this.callsIn(helper, called);
        members[name] = { ...this.placeOf(helper, helper), hidden: true, does: 'method', ...(calls === undefined ? {} : { calls }) };
        next.push(...Object.keys(calls ?? {}));
      }
    }
    return { ...own, ...(Object.keys(members).length === 0 ? {} : { members }) };
  }

  private helpersOf(source: ts.SourceFile): ReadonlyMap<string, ts.Node> {
    const t = this.typescript;
    const known = this.helpers.get(source);
    if (known !== undefined) {
      return known;
    }
    const isExported = (node: ts.Node): boolean => (t.getCombinedModifierFlags(node as ts.Declaration) & t.ModifierFlags.Export) !== 0;
    const found = source.statements.flatMap((node): (readonly [string, ts.Node])[] => {
      if (t.isFunctionDeclaration(node) && node.name !== undefined && !isExported(node)) {
        return [[node.name.text, node]];
      }
      const made = t.isVariableStatement(node) ? node.declarationList.declarations.filter((one) => !isExported(one) && this.isFunction(one.initializer)) : [];
      return made.flatMap((one) => (t.isIdentifier(one.name) ? [[one.name.text, one] as const] : []));
    });
    const helpers = new Map(found);
    this.helpers.set(source, helpers);
    return helpers;
  }

  /** The members a node calls, each with the line of the first call. */
  private callsIn(node: ts.Node, called: (call: ts.CallExpression) => string | null): { readonly calls?: Readonly<Record<string, number>> } {
    const t = this.typescript;
    const calls = new Map<string, number>();
    const visit = (inner: ts.Node): void => {
      const name = t.isCallExpression(inner) ? called(inner) : null;
      if (name !== null && !calls.has(name)) {
        calls.set(name, this.lineOf(inner, inner.getStart()));
      }
      // Within another class `this` is another one.
      if (!t.isClassLike(inner)) {
        t.forEachChild(inner, visit);
      }
    };
    t.forEachChild(node, visit);
    return calls.size === 0 ? {} : { calls: Object.fromEntries(calls) };
  }

  private placeOf(node: ts.Node, name: ts.Node): MemberPlace {
    const says = firstSentence(this.typescript, node);
    const [first, last] = [this.lineOf(node, node.getStart()), this.lineOf(node, node.end)];
    return { line: this.lineOf(node, name.getStart()), lines: last - first + 1, ...(says === '' ? {} : { says }) };
  }

  private doesOf(member: ts.ClassElement): MemberPlace['does'] {
    const t = this.typescript;
    if (t.isMethodDeclaration(member) || (t.isPropertyDeclaration(member) && this.isFunction(member.initializer))) {
      return 'method';
    }
    const holdsFunction = (node: ts.Node): boolean => this.isFunction(node) || (t.forEachChild(node, holdsFunction) ?? false);
    const works = t.isAccessor(member) || (t.isConstructorDeclaration(member) && member.body !== undefined && member.body.statements.length > 0) || (t.isPropertyDeclaration(member) && member.initializer !== undefined && holdsFunction(member.initializer));
    return works ? 'work' : undefined;
  }

  private isFunction(node: ts.Node | undefined): node is FunctionLike {
    return node !== undefined && (this.typescript.isArrowFunction(node) || this.typescript.isFunctionExpression(node));
  }

  private lineOf(node: ts.Node, at: number): number {
    return node.getSourceFile().getLineAndCharacterOfPosition(at).line + 1;
  }
}
