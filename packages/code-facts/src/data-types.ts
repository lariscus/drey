import type ts from 'typescript';

/** What lies deeper is not looked at, and counts as something that can be called. */
const DEEPEST = 8;

/** Tells a type that only holds values from one whose members can be called: the first is a form, the second an interface. */
export class DataTypes {
  private readonly known = new Map<ts.Type, boolean>();

  constructor(
    private readonly typescript: typeof ts,
    private readonly checker: Pick<ts.TypeChecker, 'getTypeAtLocation' | 'getTypeOfSymbolAtLocation' | 'getTypeArguments' | 'getIndexInfosOfType'>,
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
    const { TypeFlags } = this.typescript;
    if (type.isUnionOrIntersection()) {
      return type.types.every((one) => this.holdsOnly(one, at, above));
    }
    if ((type.flags & TypeFlags.Object) === 0) {
      return true;
    }
    if (type.getCallSignatures().length + type.getConstructSignatures().length > 0 || type.symbol?.name === 'Function') {
      return false;
    }
    if (this.isFromLibrary(type)) { // a list or a date has methods, and what it holds decides
      return this.checker.getTypeArguments(type as ts.TypeReference).every((one) => this.holdsOnly(one, at, above));
    }
    const held = [...type.getProperties().map((one) => this.checker.getTypeOfSymbolAtLocation(one, at)), ...this.checker.getIndexInfosOfType(type).map((one) => one.type)];
    return held.every((one) => this.holdsOnly(one, at, above));
  }

  private isFromLibrary(type: ts.Type): boolean {
    const declared = type.symbol?.declarations ?? [];
    const isReference = ((type as ts.ObjectType).objectFlags & (this.typescript.ObjectFlags.ClassOrInterface | this.typescript.ObjectFlags.Reference)) !== 0;
    return isReference && declared.length > 0 && declared.every((one) => one.getSourceFile().isDeclarationFile);
  }
}
