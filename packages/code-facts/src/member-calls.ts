import type ts from 'typescript';
import { ANY_MEMBER, type CallReader, type Use } from './call-reader';
import type { CodePlace, Declaration, MemberUse, TreeFacts } from './facts';
import type { HandedOver } from './handed-over';
import type { MemberNames } from './member-names';

/** By component and member: its uses, each once. */
type Found = Map<string, Map<string, Map<string, MemberUse>>>;

/** Puts what `CallReader` and `StandIns` found into the words of the facts. */
export class MemberCalls {
  constructor(
    private readonly typescript: typeof ts,
    private readonly names: MemberNames,
    private readonly reader: CallReader,
    private readonly hinted: { readonly behind: ReadonlyMap<ts.Node, ReadonlySet<ts.Node>>; readonly handed: ReturnType<HandedOver['usesOf']> },
  ) {}

  /** The uses of every public member of an exported name, also those that speak to an interface it stands behind. */
  usesOf(): Pick<TreeFacts, 'calls' | 'hiddenCalls'> {
    const found: Found = new Map();
    const hidden: Found = new Map();
    for (const [declaration, uses] of this.reader.uses) {
      this.put(found, declaration, uses);
      const through = this.ownerName(declaration);
      const classes = this.hinted.behind.get(declaration) ?? new Set<ts.Node>();
      classes.forEach((member) => this.put(found, member, uses, { through, ...manyOf(classes.size) }));
    }
    for (const { name, means, oneOf, uses } of this.hinted.handed) {
      const [through, handedAs] = [this.holderName(name), this.typescript.getNameOfDeclaration(name)?.getText()];
      const by = { through, ...(handedAs === undefined ? {} : { handedAs }), ...manyOf(oneOf) };
      means.forEach((member) => this.put(this.names.of(member)?.member === null ? hidden : found, member, uses, by));
    }
    return { calls: this.sorted(found), hiddenCalls: this.sorted(hidden) };
  }

  private sorted(found: Found): TreeFacts['calls'] {
    return Object.fromEntries([...found].sort(byKey).map(([key, members]) => [key, Object.fromEntries([...members].map(([member, uses]) => [member, [...uses.values()].sort(byPlace)]))]));
  }

  /** The calls nobody can place, as far as a member of the tree has that name. */
  unsureOf(declarations: Readonly<Record<string, Declaration>>): Record<string, CodePlace[]> {
    const members = new Set([ANY_MEMBER, ...Object.values(declarations).flatMap((one) => Object.keys(one.members))]);
    const places = [...this.reader.unsure].filter(([name]) => members.has(name)).sort(byKey);
    return Object.fromEntries(places.map(([name, nodes]) => [name, nodes.map((node) => this.names.placeOf(node)).sort(byPlace)]));
  }

  private put(found: Found, declaration: ts.Node, uses: readonly Use[], by: Pick<MemberUse, 'through' | 'handedAs' | 'oneOf'> = {}): void {
    const target = this.names.of(declaration);
    const member = target?.member ?? (by.handedAs === undefined ? undefined : this.typescript.getNameOfDeclaration(declaration as ts.Declaration)?.getText());
    if (target === null || member === undefined) {
      return;
    }
    const members = found.get(target.key) ?? new Map<string, Map<string, MemberUse>>();
    const places = members.get(member) ?? new Map<string, MemberUse>();
    for (const { at, call } of uses) {
      const use: MemberUse = { ...this.names.placeOf(at), how: call === null ? 'named' : 'call', ...by };
      places.set([use.file, use.line, use.name, use.member, use.how, by.through, by.handedAs].join('\n'), use);
    }
    found.set(target.key, members.set(member, places));
  }

  /** The same for a parameter: the function or the class that has it. */
  private holderName(name: ts.Declaration): string {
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
