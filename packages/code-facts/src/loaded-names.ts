import type ts from 'typescript';

/** What a piece of code loads: `name` is null when it is only known at run time, and `written` says it as the code does. */
export interface Loaded {
  /** `file`: a program that is started, by the path of its file. */
  readonly as: 'import' | 'file';
  readonly name: string | null;
  readonly written: string;
}

/** A constant that leads to itself ends here. */
const MOST_STEPS = 10;

/** Finds what is loaded while the program runs: `import()`, `require()` in its forms, a worker, a second process, a `URL` beside the module. */
export class LoadedNames {
  constructor(
    private readonly typescript: typeof ts,
    private readonly checker: ts.TypeChecker,
  ) {}

  /** What a call loads; null = nothing. */
  ofCall(node: ts.CallExpression | ts.NewExpression, source: ts.SourceFile): Loaded | null {
    const t = this.typescript;
    const [first] = node.arguments ?? [];
    if (first === undefined) {
      return null;
    }
    const name = this.constant(first);
    if (t.isCallExpression(node) && this.isLoader(node.expression)) {
      return { as: 'import', name, written: first.getText(source).replace(/\s+/g, ' ') };
    }
    return name !== null && this.startsFile(node, source) ? { as: 'file', name, written: name } : null;
  }

  /** `require` or `createRequire` handed on instead of called: whoever has it can load anything. */
  ofName(node: ts.Identifier, source: ts.SourceFile): Loaded | null {
    const t = this.typescript;
    const makes = node.text === 'createRequire';
    if (!makes && node.text !== 'require') {
      return null;
    }
    const isMember = t.isPropertyAccessExpression(node.parent) && node.parent.name === node;
    if (isMember && !makes && !this.isModule(node.parent.expression)) {
      return null; // a member of something else that has this name
    }
    const loader: ts.Node = isMember ? node.parent : node;
    const { parent } = loader;
    if (this.isCalled(loader) ? !makes || this.isUsedAtOnce(parent) : this.isHarmless(loader)) {
      return null;
    }
    return { as: 'import', name: null, written: loader.getText(source).replace(/\s+/g, ' ') };
  }

  private isCalled(node: ts.Node): boolean {
    return this.typescript.isCallExpression(node.parent) && node.parent.expression === node;
  }

  /** `createRequire(here)('x')`, and `const require = createRequire(here)`, whose calls are read by that name. */
  private isUsedAtOnce(made: ts.Node): boolean {
    const t = this.typescript;
    const { parent } = made;
    return this.isCalled(made) || (t.isVariableDeclaration(parent) && t.isIdentifier(parent.name) && parent.name.text === 'require');
  }

  /** `typeof require` and `require.main` load nothing. */
  private isHarmless({ parent }: ts.Node): boolean {
    const t = this.typescript;
    return t.isTypeOfExpression(parent) || (t.isPropertyAccessExpression(parent) && parent.name.text === 'main');
  }

  private isLoader(called: ts.Expression): boolean {
    const t = this.typescript;
    if (called.kind === t.SyntaxKind.ImportKeyword || (t.isIdentifier(called) && called.text === 'require')) {
      return true;
    }
    if (t.isPropertyAccessExpression(called)) {
      return called.name.text === 'require' && this.isModule(called.expression);
    }
    return t.isCallExpression(called) && this.lastName(called.expression) === 'createRequire';
  }

  /** `module` and `process.mainModule`. */
  private isModule(node: ts.Expression): boolean {
    return ['module', 'mainModule'].includes(this.lastName(node));
  }

  private lastName(node: ts.Expression): string {
    const t = this.typescript;
    return t.isIdentifier(node) ? node.text : t.isPropertyAccessExpression(node) ? node.name.text : '';
  }

  private startsFile(node: ts.CallExpression | ts.NewExpression, source: ts.SourceFile): boolean {
    const name = this.lastName(node.expression);
    if (this.typescript.isCallExpression(node)) {
      return name === 'fork';
    }
    return name === 'Worker' || name === 'SharedWorker' || (name === 'URL' && node.arguments?.[1]?.getText(source) === 'import.meta.url');
  }

  /** The text a value has in every run: written there, or in a constant of this file or another one; null = not known. */
  private constant(value: ts.Expression, steps = 0): string | null {
    const t = this.typescript;
    if (t.isStringLiteralLike(value)) {
      return value.text;
    }
    if (t.isParenthesizedExpression(value) || t.isAsExpression(value) || t.isSatisfiesExpression(value)) {
      return this.constant(value.expression, steps);
    }
    const behind = t.isIdentifier(value) && steps < MOST_STEPS ? this.valueOf(value) : undefined;
    return behind === undefined ? null : this.constant(behind, steps + 1);
  }

  /** What a `const` was given, also one of another file. */
  private valueOf(name: ts.Identifier): ts.Expression | undefined {
    const t = this.typescript;
    const near = this.checker.getSymbolAtLocation(name);
    const symbol = near !== undefined && (near.flags & t.SymbolFlags.Alias) !== 0 ? this.checker.getAliasedSymbol(near) : near;
    const declared = symbol?.valueDeclaration;
    const isConstant = declared !== undefined && t.isVariableDeclaration(declared) && (t.getCombinedNodeFlags(declared) & t.NodeFlags.Const) !== 0;
    return isConstant ? declared.initializer : undefined;
  }
}
