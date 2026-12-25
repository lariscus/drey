import type ts from 'typescript';

export type AnyCall = ts.CallExpression | ts.NewExpression;

/** What the names of the tree's own code stand for. */
export class CodeSymbols {
  constructor(
    private readonly typescript: typeof ts,
    private readonly checker: ts.TypeChecker,
    /** The files that are read, by their source. */
    private readonly files: ReadonlyMap<ts.SourceFile, string>,
  ) {}

  /** The file of the tree a node lies in; null = not one that is read. */
  fileOf(node: ts.Node): string | null {
    return this.files.get(node.getSourceFile()) ?? null;
  }

  /** The declarations a name leads to, through imports and `const { save } = store`; none = nobody knows. */
  declarationsOf(name: ts.Node): readonly ts.Declaration[] {
    const t = this.typescript;
    const near = t.isShorthandPropertyAssignment(name.parent) ? this.checker.getShorthandAssignmentValueSymbol(name.parent) : this.checker.getSymbolAtLocation(name);
    const symbol = near !== undefined && (near.flags & t.SymbolFlags.Alias) !== 0 ? this.checker.getAliasedSymbol(near) : near;
    return (symbol?.declarations ?? this.injectedMember(name)).flatMap((one) => this.takenOut(one));
  }

  /** The name of what is called: `save` of `store.save()`, of `store['save']()` and of `save()`; null = it has none. */
  calledName({ expression }: AnyCall): ts.Node | null {
    const t = this.typescript;
    const callee = this.bare(expression);
    if (t.isPropertyAccessExpression(callee)) {
      return callee.name;
    }
    if (t.isElementAccessExpression(callee)) {
      return t.isStringLiteralLike(callee.argumentExpression) ? callee.argumentExpression : null;
    }
    return t.isIdentifier(callee) || callee.kind === t.SyntaxKind.SuperKeyword ? callee : null;
  }

  /** What a name in the same file is declared as, without looking behind it. */
  symbolOf(name: ts.Node): ts.Declaration | undefined {
    return this.checker.getSymbolAtLocation(name)?.declarations?.[0];
  }

  /** What a call of a function names: the function, or the variable or member that holds it; null = it has no name. */
  holderOf(node: ts.Node): ts.Node | null {
    const t = this.typescript;
    if (t.isFunctionDeclaration(node) || t.isMethodDeclaration(node)) {
      return node;
    }
    if (t.isConstructorDeclaration(node)) {
      return node.parent;
    }
    const holder = node.parent;
    const isHeld = (t.isArrowFunction(node) || t.isFunctionExpression(node)) && (t.isVariableDeclaration(holder) || t.isPropertyDeclaration(holder) || t.isPropertyAssignment(holder));
    return isHeld ? holder : null;
  }

  /** An expression without the brackets and type words around it. */
  bare(node: ts.Expression): ts.Expression {
    const t = this.typescript;
    let at = node;
    while (t.isParenthesizedExpression(at) || t.isNonNullExpression(at) || t.isAsExpression(at) || t.isSatisfiesExpression(at)) {
      at = at.expression;
    }
    return at;
  }

  /** The same outwards: an expression with the brackets and type words around it. */
  wrapped(node: ts.Expression): ts.Expression {
    const t = this.typescript;
    let at = node;
    while (t.isParenthesizedExpression(at.parent) || t.isNonNullExpression(at.parent) || t.isAsExpression(at.parent) || t.isSatisfiesExpression(at.parent)) {
      at = at.parent;
    }
    return at;
  }

  typeOf(node: ts.Expression): ts.Type {
    return this.checker.getTypeAtLocation(node);
  }

  /** Whether an expression is an object of a class or an interface of the tree. */
  isOwnObject(node: ts.Expression): boolean {
    const declared = this.checker.getTypeAtLocation(node).symbol?.declarations ?? [];
    return declared.some((one) => (this.typescript.isClassLike(one) || this.typescript.isInterfaceDeclaration(one)) && this.fileOf(one) !== null);
  }

  /** Whether a declaration is a function or has one as its value or its type. */
  isFunction(node: ts.Node): boolean {
    const t = this.typescript;
    if (t.isMethodDeclaration(node) || t.isMethodSignature(node) || t.isFunctionDeclaration(node)) {
      return true;
    }
    if (t.isPropertySignature(node)) {
      return this.isFunctionType(node.type);
    }
    const value = t.isVariableDeclaration(node) || t.isPropertyDeclaration(node) || t.isPropertyAssignment(node) ? node.initializer : undefined;
    return value !== undefined && (t.isArrowFunction(this.bare(value)) || t.isFunctionExpression(this.bare(value)));
  }

  isFunctionType(type: ts.TypeNode | undefined): boolean {
    return type !== undefined && this.typescript.isFunctionTypeNode(type);
  }

  /** The type that is asked of an expression where it stands. For what an injected object is given, its class says it. */
  wantedType(node: ts.Expression): ts.Type | undefined {
    const t = this.typescript;
    const wanted = this.checker.getContextualType(node);
    if (wanted !== undefined && (wanted.flags & t.TypeFlags.Any) === 0) {
      return this.checker.getNonNullableType(wanted);
    }
    const call = node.parent;
    const name = t.isCallExpression(call) && call.expression !== node ? this.calledName(call) : null;
    const [called] = name === null ? [] : this.injectedMember(name);
    const type = called !== undefined && t.isMethodDeclaration(called) ? called.parameters[(call as ts.CallExpression).arguments.indexOf(node)]?.type : undefined;
    return type === undefined ? undefined : this.checker.getNonNullableType(this.checker.getTypeFromTypeNode(type));
  }

  /**
   * `this.store.save` where `store = inject(Store)`: Angular's `inject` gives an object of the class it is handed. Its
   * package is not in the tree, so the compiler cannot tell.
   */
  private injectedMember(name: ts.Node): readonly ts.Declaration[] {
    const t = this.typescript;
    const isMember = t.isPropertyAccessExpression(name.parent) && name.parent.name === name;
    const type = isMember ? this.injectedType((name.parent as ts.PropertyAccessExpression).expression) : undefined;
    return type?.getProperty((name as ts.Identifier).text)?.declarations ?? [];
  }

  /** The class of `inject(Store)`, and of a name that was given this where it is declared. */
  injectedType(node: ts.Expression): ts.Type | undefined {
    const t = this.typescript;
    const bare = this.bare(node);
    const value = t.isCallExpression(bare) ? bare : this.firstValueOf(bare);
    if (value === undefined || !t.isCallExpression(value) || !t.isIdentifier(value.expression) || value.expression.text !== 'inject') {
      return undefined;
    }
    const [wanted] = value.arguments;
    const given = wanted !== undefined && t.isIdentifier(wanted) ? this.declarationsOf(wanted).find((one) => t.isClassLike(one)) : undefined;
    return given === undefined ? undefined : this.checker.getTypeAtLocation(given);
  }

  /** What a variable or a property was given where it is declared. */
  private firstValueOf(holder: ts.Expression): ts.Expression | undefined {
    const t = this.typescript;
    const name = t.isPropertyAccessExpression(holder) ? holder.name : holder;
    const [held] = t.isIdentifier(name) ? this.declarationsOf(name) : [];
    return held !== undefined && (t.isPropertyDeclaration(held) || t.isVariableDeclaration(held)) ? held.initializer : undefined;
  }

  /** For a name taken out of an object the member it was taken from. */
  private takenOut(declaration: ts.Declaration): readonly ts.Declaration[] {
    const t = this.typescript;
    if (!t.isBindingElement(declaration) || !t.isObjectBindingPattern(declaration.parent) || declaration.dotDotDotToken !== undefined) {
      return [declaration];
    }
    const name = declaration.propertyName ?? declaration.name;
    const member = t.isIdentifier(name) || t.isStringLiteralLike(name) ? this.checker.getTypeAtLocation(declaration.parent).getProperty(name.text) : undefined;
    return member?.declarations ?? [declaration];
  }
}
