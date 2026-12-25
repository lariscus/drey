import type ts from 'typescript';
import { TREE_ROOT } from './tree-host';

/** What lies deeper is not looked at, and counts as something that can be called. */
const DEEPEST = 8;
/** Types of the language whose methods only read or change what they hold. Any other one with a method is no data. */
const VALUES: ReadonlySet<string> = new Set([
  'Array', 'ReadonlyArray', 'Date', 'RegExp', 'Map', 'ReadonlyMap', 'Set', 'ReadonlySet', 'ArrayBuffer', 'SharedArrayBuffer', 'Int8Array', 'Uint8Array', 'Uint8ClampedArray',
  'Int16Array', 'Uint16Array', 'Int32Array', 'Uint32Array', 'Float32Array', 'Float64Array', 'BigInt64Array', 'BigUint64Array',
]);

/**
 * Tells a type that only holds values from one whose members can be called: the first is a form, the second an interface.
 * What it cannot tell is no data: `any`, a type out of a package nobody read, a parameter, a condition.
 */
export class DataTypes {
  private readonly known = new Map<ts.Type, boolean>();

  constructor(
    private readonly typescript: typeof ts,
    private readonly checker: Pick<ts.TypeChecker, 'getTypeAtLocation' | 'getTypeOfSymbolAtLocation' | 'getTypeArguments' | 'getIndexInfosOfType' | 'isTupleType'>,
  ) {}

  isData(node: ts.InterfaceDeclaration | ts.TypeAliasDeclaration): boolean {
    return this.holdsOnly(this.checker.getTypeAtLocation(node), node, []);
  }

  private holdsOnly(type: ts.Type, at: ts.Node, above: readonly ts.Type[]): boolean {
    const known = this.known.get(type);
    if (known !== undefined || above.includes(type)) {
      return known ?? true;
    }
    const answer = above.length < DEEPEST && this.look(type, at, [...above, type]);
    // One that is met again inside itself was not looked at to its end there.
    if (above.length === 0) {
      this.known.set(type, answer);
    }
    return answer;
  }

  private look(type: ts.Type, at: ts.Node, above: readonly ts.Type[]): boolean {
    if (type.isUnionOrIntersection()) {
      return type.types.every((one) => this.holdsOnly(one, at, above));
    }
    if ((type.flags & this.typescript.TypeFlags.Object) === 0) {
      return this.isPlain(type);
    }
    if (type.getCallSignatures().length + type.getConstructSignatures().length > 0) {
      return false;
    }
    if (this.checker.isTupleType(type) || this.isValue(type)) { // a list or a date has methods, and what it holds decides
      return this.argumentsOf(type as Partial<ts.TypeReference>).every((one) => this.holdsOnly(one, at, above));
    }
    const held = [...type.getProperties().map((one) => this.checker.getTypeOfSymbolAtLocation(one, at)), ...this.checker.getIndexInfosOfType(type).map((one) => one.type)];
    return held.length > 0 && held.every((one) => this.holdsOnly(one, at, above)); // anything fits an empty form
  }

  /** A text, a number and the like. */
  private isPlain({ flags }: ts.Type): boolean {
    const { StringLike, NumberLike, BigIntLike, BooleanLike, EnumLike, ESSymbolLike, Undefined, Null, Void, Never } = this.typescript.TypeFlags;
    return (flags & (StringLike | NumberLike | BigIntLike | BooleanLike | EnumLike | ESSymbolLike | Undefined | Null | Void | Never)) !== 0;
  }

  /** All that does not lie in the tree came with the compiler. */
  private isValue({ symbol }: ts.Type): boolean {
    const declared = (symbol as ts.Symbol | undefined)?.declarations ?? [];
    return VALUES.has(symbol?.name) && declared.length > 0 && declared.every((one) => !one.getSourceFile().fileName.startsWith(`${TREE_ROOT}/`));
  }

  /** Without the type of the list itself, which the compiler may put behind them. A date has none. */
  private argumentsOf(type: Partial<ts.TypeReference>): readonly ts.Type[] {
    return type.target === undefined ? [] : this.checker.getTypeArguments(type as ts.TypeReference).slice(0, type.target.typeParameters?.length ?? 0);
  }
}
