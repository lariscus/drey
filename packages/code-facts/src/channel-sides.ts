import type ts from 'typescript';
import type { CodeSymbols } from './code-symbols';
import type { MemberRef } from './facts';
import type { FileImports } from './file-imports';
import type { MemberNames } from './member-names';

const EXPOSES = 'electron.contextBridge.exposeInMainWorld';

/**
 * Finds who stands behind the two ends of a channel. A window never calls `ipcRenderer`: a preload script puts an object
 * on `window`, and the window calls that. And what answers in the main process mostly hands the question on.
 */
export class ChannelSides {
  /** The objects put on `window`, each with the name it has there. */
  private readonly exposed = new Map<ts.Node, string>();
  private window: ts.Type | null | undefined;

  constructor(
    private readonly typescript: typeof ts,
    private readonly checker: ts.TypeChecker,
    private readonly symbols: CodeSymbols,
    private readonly names: MemberNames,
  ) {}

  /** Remembers `contextBridge.exposeInMainWorld('api', api)`. */
  read(call: ts.CallExpression, imports: FileImports): void {
    const t = this.typescript;
    let root: ts.Expression = call.expression;
    while (t.isPropertyAccessExpression(root)) {
      root = root.expression;
    }
    const [name, given] = call.arguments;
    if (!t.isIdentifier(root) || imports.nameOf(root) !== EXPOSES || name === undefined || given === undefined || !t.isStringLiteralLike(name)) {
      return;
    }
    const [declared] = t.isIdentifier(given) ? this.symbols.declarationsOf(given) : [];
    const value = declared !== undefined && t.isVariableDeclaration(declared) ? declared.initializer : given;
    if (value !== undefined) {
      this.exposed.set(this.symbols.bare(value), name.text);
    }
  }

  /**
   * The member a window calls to reach this end: `NotesApi.save` for the `invoke` inside `save` of an object on `window`,
   * when `Window` says that the object is a `NotesApi`. null = the code does not say it.
   */
  servedBy(end: ts.Node): MemberRef | null {
    const path = this.pathOnWindow(end);
    this.window ??= path === null ? undefined : this.windowType(end);
    let type = this.window ?? undefined;
    let member: ts.Symbol | undefined;
    for (const name of path ?? []) {
      member = type?.getProperty(name);
      type = member === undefined ? undefined : this.checker.getNonNullableType(this.checker.getTypeOfSymbolAtLocation(member, end));
    }
    const [declared] = member?.declarations?.filter((one) => this.symbols.fileOf(one) !== null) ?? [];
    return declared === undefined ? null : this.refOf(declared);
  }

  /** The members a handler hands the question to: every answer it gives is theirs, but for a fixed one such as `null`. */
  answeredBy(handler: ts.Expression | undefined): readonly MemberRef[] {
    const t = this.typescript;
    if (handler === undefined) {
      return [];
    }
    const node = this.symbols.bare(handler);
    const isWritten = t.isArrowFunction(node) || t.isFunctionExpression(node);
    const called = isWritten ? this.answersOf(node.body).flatMap((one) => this.calledIn(one)) : [t.isPropertyAccessExpression(node) ? node.name : node];
    const found = called.map((name) => this.symbols.declarationsOf(name).flatMap((one) => this.refOf(one) ?? []));
    const refs = found.some((one) => one.length === 0) ? [] : found.flat();
    return [...new Map(refs.map((one) => [`${one.key}|${one.member}`, one])).values()];
  }

  /** `['api', 'notes', 'save']` for what lies in `save` of `notes` of the object put on `window` as `api`. */
  private pathOnWindow(end: ts.Node): readonly string[] | null {
    const t = this.typescript;
    const path: string[] = [];
    for (let at = end; at.parent !== undefined; at = at.parent) {
      if ((t.isPropertyAssignment(at) || t.isMethodDeclaration(at)) && t.isObjectLiteralExpression(at.parent)) {
        const name = this.exposed.get(at.parent);
        path.unshift(at.name.getText());
        if (name !== undefined) {
          return [name, ...path];
        }
      }
    }
    return null;
  }

  private windowType(at: ts.Node): ts.Type | null {
    const symbol = this.checker.getSymbolsInScope(at, this.typescript.SymbolFlags.Interface).find(({ name }) => name === 'Window');
    return symbol === undefined ? null : this.checker.getDeclaredTypeOfSymbol(symbol);
  }

  private answersOf(body: ts.ConciseBody): readonly ts.Expression[] {
    const t = this.typescript;
    if (!t.isBlock(body)) {
      return [body];
    }
    const found: ts.Expression[] = [];
    const visit = (node: ts.Node): void => {
      if (t.isReturnStatement(node) && node.expression !== undefined) {
        found.push(node.expression);
      } else if (!t.isFunctionLike(node)) {
        t.forEachChild(node, visit);
      }
    };
    visit(body);
    const [only] = body.statements;
    return found.length === 0 && body.statements.length === 1 && only !== undefined && t.isExpressionStatement(only) ? [only.expression] : found;
  }

  /** The name of what an answer comes from, or what else stands there; nothing for a fixed answer. */
  private calledIn(answer: ts.Expression): readonly ts.Node[] {
    const t = this.typescript;
    const node = this.symbols.bare(answer);
    if (t.isAwaitExpression(node) || t.isVoidExpression(node)) {
      return this.calledIn(node.expression);
    }
    if (t.isConditionalExpression(node)) {
      return [...this.calledIn(node.whenTrue), ...this.calledIn(node.whenFalse)];
    }
    const isFixed = t.isLiteralExpression(node) || [t.SyntaxKind.NullKeyword, t.SyntaxKind.TrueKeyword, t.SyntaxKind.FalseKeyword].includes(node.kind) || node.getText() === 'undefined';
    return isFixed ? [] : [t.isCallExpression(node) ? (this.symbols.calledName(node) ?? node) : node];
  }

  private refOf(declaration: ts.Node): MemberRef | null {
    const found = this.names.of(declaration);
    return found === null || found.member === null ? null : { key: found.key, member: found.member };
  }
}
