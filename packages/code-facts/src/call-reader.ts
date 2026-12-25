import type ts from 'typescript';
import type { AnyCall, CodeSymbols } from './code-symbols';
import { FileImports } from './file-imports';
import { push } from './push';

/** One use of a declaration. */
export interface Use {
  /** The name that is written there. */
  readonly at: ts.Node;
  /** The call; null = it is only named. */
  readonly call: AnyCall | null;
  /** The type here is one of several, and each has a declaration of its own: all of them. */
  readonly among?: readonly ts.Declaration[];
  /** `super.save()`: what stands behind the base class is not asked. */
  readonly isSuper?: true;
}

/** The name `gaps.calls` has for a member that is only known at run time. */
export const ANY_MEMBER = '*';

/** Collects every call of the tree's own code by the declaration it means, and those that mean nobody knows what. */
export class CallReader {
  readonly uses = new Map<ts.Node, Use[]>();
  /** By the parameter: the uses of a function under the name it was handed in as. */
  readonly held = new Map<ts.Node, Use[]>();
  /** By the name that is called: calls of something whose type is not known. */
  readonly unsure = new Map<string, ts.Node[]>();

  constructor(
    private readonly typescript: typeof ts,
    private readonly symbols: CodeSymbols,
    /** Whether an import leads into the tree; one that does not brings nothing of its own code. */
    private readonly isOwn: (module: string, from: string) => boolean,
  ) {}

  read(source: ts.SourceFile, file: string): void {
    const t = this.typescript;
    const imports = new FileImports(t, source);
    const visit = (node: ts.Node): void => {
      if (this.holdsNoCall(node)) {
        return;
      }
      if (t.isCallExpression(node) || t.isNewExpression(node)) {
        this.called(node, imports, file);
      } else if (t.isPropertyAccessExpression(node) || t.isIdentifier(node)) {
        this.named(node);
      }
      t.forEachChild(node, visit);
    };
    visit(source);
  }

  private holdsNoCall(node: ts.Node): boolean {
    const t = this.typescript;
    return t.isImportDeclaration(node) || t.isExportDeclaration(node) || t.isInterfaceDeclaration(node) || (t.isTypeNode(node) && !t.isExpressionWithTypeArguments(node));
  }

  private called(call: AnyCall, imports: FileImports, file: string): void {
    const t = this.typescript;
    const at = this.symbols.calledName(call);
    if (at === null) {
      this.computed(call);
      return;
    }
    const found = this.symbols.declarationsOf(at);
    const use: Use = { at, call, ...(new Set(found.map(({ parent }) => parent)).size > 1 ? { among: found } : {}), ...(t.isPropertyAccessExpression(at.parent) && at.parent.expression.kind === t.SyntaxKind.SuperKeyword ? { isSuper: true } : {}) };
    found.filter((one) => this.isKept(one)).forEach((one) => this.add(one, use));
    found.filter((one) => t.isParameter(one)).forEach((one) => push(this.held, one, use));
    const isMember = !t.isIdentifier(at) || t.isPropertyAccessExpression(at.parent);
    if (found.length === 0 && isMember && at.kind !== t.SyntaxKind.SuperKeyword && !this.isFromOutside(call.expression, imports, file)) {
      push(this.unsure, (at as ts.Identifier | ts.StringLiteral).text, at);
    }
  }

  /** `store[name]()`: it may mean any member, when the store is one of the tree. */
  private computed({ expression }: AnyCall): void {
    const callee = this.symbols.bare(expression);
    if (this.typescript.isElementAccessExpression(callee) && this.symbols.isOwnObject(callee.expression)) {
      push(this.unsure, ANY_MEMBER, callee);
    }
  }

  /** `fs.readFile()` of an installed package: it is known not to be the tree's own. */
  private isFromOutside(callee: ts.Expression, imports: FileImports, file: string): boolean {
    const t = this.typescript;
    let root = this.symbols.bare(callee);
    while (t.isPropertyAccessExpression(root) || t.isElementAccessExpression(root) || t.isCallExpression(root)) {
      root = this.symbols.bare(root.expression);
    }
    const module = t.isIdentifier(root) ? imports.moduleOf(root) : null;
    return module !== null && !this.isOwn(module, file);
  }

  /** A function that is named and not called: `list.map(upper)`, `{ save: store.save }`. */
  private named(node: ts.PropertyAccessExpression | ts.Identifier): void {
    const at = this.typescript.isIdentifier(node) ? node : node.name;
    if (this.isNoUse(node)) {
      return;
    }
    const found = this.symbols.declarationsOf(at);
    found.filter((one) => this.isKept(one) && this.symbols.isFunction(one)).forEach((one) => this.add(one, { at, call: null }));
    found.filter((one) => this.typescript.isParameter(one) && this.symbols.isFunctionType(one.type)).forEach((one) => push(this.held, one, { at, call: null }));
  }

  /** What `called` counts, what is set, and a name in its own declaration. */
  private isNoUse(node: ts.PropertyAccessExpression | ts.Identifier): boolean {
    const t = this.typescript;
    const at = this.symbols.wrapped(node);
    const { parent } = at;
    if (t.isCallExpression(parent) || t.isNewExpression(parent)) {
      return parent.expression === at;
    }
    if (t.isBinaryExpression(parent)) {
      return parent.operatorToken.kind === t.SyntaxKind.EqualsToken && parent.left === at;
    }
    return t.isIdentifier(node) && this.isDeclared(node);
  }

  private isDeclared(node: ts.Identifier): boolean {
    const t = this.typescript;
    const { parent } = node;
    const isName = (parent as ts.Node & { readonly name?: ts.Node }).name === node && !t.isShorthandPropertyAssignment(parent);
    return isName || t.isBindingElement(parent) || t.isJsxClosingElement(parent);
  }

  /** A declaration of the tree that can be a member or a function; a parameter or a loop variable says nothing. */
  private isKept(node: ts.Declaration): boolean {
    return !this.typescript.isParameter(node) && !this.typescript.isBindingElement(node) && this.symbols.fileOf(node) !== null;
  }

  private add(declaration: ts.Node, use: Use): void {
    push(this.uses, declaration, use);
  }
}
