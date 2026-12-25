import type ts from 'typescript';
import type { CodeSymbols } from './code-symbols';

/** So deep types that stand in types are compared; deeper ones count as unknown. */
const MOST_DEEP = 8;

/** What is learned where a value of one type is used as another. */
export interface PairListener {
  /** Who asks for the member `asked` can get `given`. */
  readonly member: (asked: ts.Declaration, given: ts.Declaration) => void;
  /** Who asks for this member can get something nobody can follow; it comes from `at`. */
  readonly open: (asked: ts.Declaration, at: ts.Node) => void;
}

/** One value that is used as another type, at a place of the code. */
interface Pair {
  readonly wanted: ts.Type;
  readonly given: ts.Type;
  readonly at: ts.Node;
  readonly depth: number;
}

/**
 * Compares the type a value has with the type it is used as, and everything inside: `Cloud` used as `Port`, `Cloud[]` as
 * `Port[]`, `() => Cloud` as `() => Port`, `{ port: Cloud }` as `{ port: Port }`. Each pair of types is looked at once.
 */
export class TypePairs {
  private readonly known = new Map<ts.Type, Set<ts.Type>>();

  constructor(
    private readonly typescript: typeof ts,
    private readonly checker: ts.TypeChecker,
    private readonly symbols: CodeSymbols,
    private readonly found: PairListener,
  ) {}

  add(wanted: ts.Type, given: ts.Type, at: ts.Node): void {
    this.pair({ wanted, given, at, depth: 0 });
  }

  private pair(pair: Pair): void {
    const { wanted, given } = pair;
    if (wanted === given || this.isPlain(wanted) || this.isPlain(given) || !this.isNew(wanted, given)) {
      return;
    }
    const [asked, brought] = [this.partsOf(wanted), this.partsOf(given)];
    if (asked.length !== 1 || brought.length !== 1 || asked[0] !== wanted || brought[0] !== given) {
      asked.forEach((one) => brought.forEach((other) => this.pair({ ...pair, wanted: one, given: other })));
    } else if (this.isAny(wanted)) {
      // Somebody unknown calls the function: with what, nobody knows.
      this.signatures({ ...pair, wanted: given, given: wanted }, true);
    } else {
      this.compare(pair);
    }
  }

  private compare(pair: Pair): void {
    const { wanted, given, at } = pair;
    const isUnknown = this.isAny(given) || pair.depth >= MOST_DEEP;
    for (const member of this.ownMembersOf(wanted)) {
      const own = member.declarations!.filter((one) => this.symbols.fileOf(one) !== null);
      const other = isUnknown ? undefined : given.getProperty(member.name);
      own.forEach((one) => (isUnknown ? this.found.open(one, at) : other?.declarations?.filter((by) => by !== one).forEach((by) => this.found.member(one, by))));
      if (pair.depth < MOST_DEEP && (isUnknown || other !== undefined)) {
        this.inside(pair, this.checker.getTypeOfSymbol(member), other === undefined ? given : this.checker.getTypeOfSymbol(other));
      }
    }
    if (pair.depth < MOST_DEEP) {
      this.listed(pair);
      this.signatures(pair, false);
    }
  }

  private inside(pair: Pair, wanted: ts.Type, given: ts.Type): void {
    this.pair({ ...pair, wanted, given, depth: pair.depth + 1 });
  }

  /** What a list, a promise or a map holds. Of two kinds of them nobody says here which part is which: each can be each. */
  private listed(pair: Pair): void {
    const { wanted, given } = pair;
    const [asked, brought] = [this.argumentsOf(wanted), this.argumentsOf(given)];
    const isSame = (wanted as ts.TypeReference).target === (given as ts.TypeReference).target;
    asked.forEach((one, at) => (isSame ? [brought[at] ?? given] : brought.length === 0 ? [given] : brought).forEach((other) => this.inside(pair, one, other)));
    const index = this.checker.getIndexInfosOfType(wanted);
    if (index.length > 0 && !this.isAny(given)) {
      const values = [...this.checker.getIndexInfosOfType(given).map(({ type }) => type), ...this.checker.getPropertiesOfType(given).filter((one) => this.isOwn(one)).map((one) => this.checker.getTypeOfSymbol(one))];
      index.forEach(({ type }) => values.forEach((one) => this.inside(pair, type, one)));
    }
  }

  /** A function used as another one: its answer is used as the other's, and the other's arguments as its own. */
  private signatures(pair: Pair, isCalledByAnybody: boolean): void {
    const { Call, Construct } = this.typescript.SignatureKind;
    for (const kind of [Call, Construct]) {
      const others = this.checker.getSignaturesOfType(pair.given, kind);
      for (const one of this.checker.getSignaturesOfType(pair.wanted, kind).filter(({ declaration }) => declaration !== undefined && this.symbols.fileOf(declaration) !== null)) {
        if (isCalledByAnybody) {
          one.parameters.forEach((parameter) => this.inside(pair, this.checker.getTypeOfSymbol(parameter), pair.given));
        } else if (this.isAny(pair.given)) {
          this.inside(pair, one.getReturnType(), pair.given);
        }
        others.forEach((other) => this.twoFunctions(pair, one, other));
      }
    }
  }

  private twoFunctions(pair: Pair, wanted: ts.Signature, given: ts.Signature): void {
    this.inside(pair, wanted.getReturnType(), given.getReturnType());
    given.parameters.forEach((parameter, at) => {
      const by = wanted.parameters[at];
      if (by !== undefined) {
        this.inside(pair, this.checker.getTypeOfSymbol(parameter), this.checker.getTypeOfSymbol(by));
      }
    });
  }

  /** `A | B` is each of them, and `T extends A` is an `A`. */
  private partsOf(type: ts.Type): readonly ts.Type[] {
    if (type.isUnion()) {
      return type.types.flatMap((one) => (this.isPlain(one) ? [] : this.partsOf(one)));
    }
    const base = (type.flags & this.typescript.TypeFlags.Instantiable) !== 0 ? this.checker.getBaseConstraintOfType(type) : type;
    return base === undefined || base === type ? [type] : this.partsOf(base);
  }

  private argumentsOf(type: ts.Type): readonly ts.Type[] {
    const t = this.typescript;
    const isReference = (type.flags & t.TypeFlags.Object) !== 0 && ((type as ts.ObjectType).objectFlags & t.ObjectFlags.Reference) !== 0;
    return isReference ? this.checker.getTypeArguments(type as ts.TypeReference) : [];
  }

  private ownMembersOf(type: ts.Type): readonly ts.Symbol[] {
    return this.checker.getPropertiesOfType(type).filter((one) => this.isOwn(one));
  }

  private isOwn({ declarations = [] }: ts.Symbol): boolean {
    return declarations.some((one) => this.symbols.fileOf(one) !== null);
  }

  private isNew(wanted: ts.Type, given: ts.Type): boolean {
    const known = this.known.get(wanted) ?? new Set<ts.Type>();
    this.known.set(wanted, known);
    return !known.has(given) && known.add(given).has(given);
  }

  private isAny(type: ts.Type): boolean {
    const { Any, Unknown } = this.typescript.TypeFlags;
    return (type.flags & (Any | Unknown)) !== 0;
  }

  /** A text, a number, nothing: no member of the tree stands behind it. */
  isPlain({ flags }: ts.Type): boolean {
    const { StringLike, NumberLike, BigIntLike, BooleanLike, ESSymbolLike, VoidLike, Null, Never } = this.typescript.TypeFlags;
    return (flags & (StringLike | NumberLike | BigIntLike | BooleanLike | ESSymbolLike | VoidLike | Null | Never)) !== 0;
  }
}
