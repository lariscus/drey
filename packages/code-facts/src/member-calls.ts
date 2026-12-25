import type ts from 'typescript';
import { ANY_MEMBER, type CallReader, type Use } from './call-reader';
import type { CodePlace, Declaration, MemberUse, TreeFacts } from './facts';
import type { CalledCode } from './fillings';
import type { Reached } from './handed-over';
import type { MemberNames } from './member-names';

/** By component and member: its uses, each once. */
type Found = Map<string, Map<string, Map<string, MemberUse>>>;

/** Puts what `CallReader` and `StandIns` found into the words of the facts. */
export class MemberCalls {
  private readonly reached = new Map<ts.Node, Reached>();

  constructor(
    private readonly typescript: typeof ts,
    private readonly names: MemberNames,
    private readonly found: {
      readonly reader: CallReader;
      readonly code: CalledCode;
      /** What a call of a declaration can reach. */
      readonly reachedBy: (declaration: ts.Node) => Reached;
    },
  ) {}

  /** The uses of every public member of an exported name, also those that speak to an interface it stands behind. */
  usesOf(): Pick<TreeFacts, 'calls' | 'hiddenCalls'> {
    const found: Found = new Map();
    const hidden: Found = new Map();
    for (const [declaration, uses] of [...this.found.reader.uses, ...this.found.reader.held]) {
      const { all, means } = this.reachedBy(declaration);
      if (!this.typescript.isParameter(declaration)) {
        // Who speaks to an interface means the interface, whoever answers for it.
        this.put(found, declaration, uses, all.has(declaration) ? manyOf(all.size) : {});
      }
      const open = uses.filter(({ isSuper }) => isSuper !== true);
      const through = this.holderName(declaration);
      this.found.code.behind.get(declaration)?.forEach((member) => this.put(found, member, open, { through, ...manyOf(all.size) }));
      const handedAs = this.typescript.getNameOfDeclaration(declaration as ts.Declaration)?.getText();
      const by = { through, ...(handedAs === undefined ? {} : { handedAs }), ...manyOf(all.size) };
      means.forEach((member) => this.put(this.names.of(member)?.member === null ? hidden : found, member, open, by));
    }
    return { calls: this.sorted(found), hiddenCalls: this.sorted(hidden) };
  }

  private sorted(found: Found): TreeFacts['calls'] {
    return Object.fromEntries([...found].sort(byKey).map(([key, members]) => [key, Object.fromEntries([...members].map(([member, uses]) => [member, [...uses.values()].sort(byPlace)]))]));
  }

  /** The calls nobody can place, as far as a member of the tree has that name. */
  unsureOf(declarations: Readonly<Record<string, Declaration>>): Record<string, CodePlace[]> {
    const members = new Set([ANY_MEMBER, ...Object.values(declarations).flatMap((one) => Object.keys(one.members))]);
    const places = [...this.found.reader.unsure].filter(([name]) => members.has(name)).sort(byKey);
    return Object.fromEntries(places.map(([name, nodes]) => [name, nodes.map((node) => this.names.placeOf(node)).sort(byPlace)]));
  }

  private reachedBy(declaration: ts.Node): Reached {
    const reached = this.reached.get(declaration) ?? this.found.reachedBy(declaration);
    this.reached.set(declaration, reached);
    return reached;
  }

  /** So many can be called by one use. */
  private countOf({ among, isSuper }: Use, oneOf = 1): number {
    return isSuper === true ? 1 : among === undefined ? oneOf : new Set(among.flatMap((one) => [...this.reachedBy(one).all])).size;
  }

  private put(found: Found, declaration: ts.Node, uses: readonly Use[], { oneOf, ...by }: Pick<MemberUse, 'through' | 'handedAs' | 'oneOf'> = {}): void {
    const target = this.names.of(declaration);
    const member = target?.member ?? this.hiddenName(declaration, by.handedAs);
    if (target === null || member === undefined || uses.length === 0) {
      return;
    }
    const members = found.get(target.key) ?? new Map<string, Map<string, MemberUse>>();
    const places = members.get(member) ?? new Map<string, MemberUse>();
    for (const one of uses) {
      const use: MemberUse = { ...this.names.placeOf(one.at), how: one.call === null ? 'named' : 'call', ...by, ...manyOf(this.countOf(one, oneOf)) };
      places.set([use.file, use.line, use.name, use.member, use.how, by.through, by.handedAs].join('\n'), use);
    }
    found.set(target.key, members.set(member, places));
  }

  /** A hidden member is named only where it was handed over. */
  private hiddenName(declaration: ts.Node, handedAs: string | undefined): string | undefined {
    return handedAs === undefined ? undefined : this.typescript.getNameOfDeclaration(declaration as ts.Declaration)?.getText();
  }

  /** The same for a parameter: the function or the class that has it. */
  private holderName(name: ts.Node): string {
    if (!this.typescript.isParameter(name)) {
      return this.ownerName(name);
    }
    const found = this.names.of(name.parent) ?? this.names.of(name.parent.parent);
    return found?.key ?? this.names.placeOf(name).file;
  }

  /** The interface or class a member belongs to, exported or not. */
  private ownerName({ parent }: ts.Node): string {
    const t = this.typescript;
    const { file } = this.names.placeOf(parent);
    const named = t.isTypeLiteralNode(parent) ? parent.parent : parent;
    const name = t.isInterfaceDeclaration(named) || t.isTypeAliasDeclaration(named) || t.isClassLike(named) ? named.name?.text : undefined;
    return name === undefined ? file : `${file}::${name}`;
  }
}

const manyOf = (oneOf: number): Pick<MemberUse, 'oneOf'> => (oneOf > 1 ? { oneOf } : {});
const byKey = ([a]: readonly [string, unknown], [b]: readonly [string, unknown]): number => (a < b ? -1 : 1);
const byPlace = (a: CodePlace, b: CodePlace): number => (a.file === b.file ? a.line - b.line : a.file < b.file ? -1 : 1);

/** The classes among the exported names whose decorator gives them an HTML template. */
export function classesWithTemplate(typescript: typeof ts, keyOf: ReadonlyMap<ts.Node, string>): string[] {
  const t = typescript;
  const hasTemplate = ({ expression }: ts.Decorator): boolean => {
    const [given] = t.isCallExpression(expression) ? expression.arguments : [];
    return given !== undefined && t.isObjectLiteralExpression(given) && given.properties.some(({ name }) => name !== undefined && t.isIdentifier(name) && /^template(Url)?$/.test(name.text));
  };
  return [...keyOf].filter(([node]) => t.isClassDeclaration(node) && (t.getDecorators(node) ?? []).some(hasTemplate)).map(([, key]) => key).sort();
}
