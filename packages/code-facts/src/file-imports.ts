import type ts from 'typescript';

/** What one name of a file stands for: a module, and the name in it; '' = the module itself. */
interface Taken {
  readonly module: string;
  readonly name: string;
}

const moduleName = (text: string): string => text.replace(/^node:/, '').replace(/^fs\/promises$/, 'fs.promises');

/** The names one file takes from other modules, whatever it calls them itself. */
export class FileImports {
  private readonly taken = new Map<string, Taken>();

  constructor(
    private readonly typescript: typeof ts,
    source: ts.SourceFile,
  ) {
    const visit = (node: ts.Node): void => {
      this.take(node);
      typescript.forEachChild(node, visit);
    };
    visit(source);
  }

  /** `child_process.execFile` for `run`, imported as `{ execFile as run }`, and for `cp.execFile`; null = nothing imported. */
  nameOf(node: ts.Identifier): string | null {
    const t = this.typescript;
    const taken = this.taken.get(node.text);
    if (taken === undefined || ((t.isPropertyAccessExpression(node.parent) || t.isPropertyAssignment(node.parent)) && node.parent.name === node)) {
      return null;
    }
    const names = [taken.module, taken.name];
    for (let at: ts.Node = node; t.isPropertyAccessExpression(at.parent) && at.parent.expression === at; at = at.parent) {
      names.push(at.parent.name.text);
    }
    return names.filter((name) => name !== '' && name !== 'default').join('.');
  }

  /** The module a name of this file was imported from, as it is written without `node:`; null = nothing imported. */
  moduleOf(node: ts.Identifier): string | null {
    return this.taken.get(node.text)?.module ?? null;
  }

  private take(node: ts.Node): void {
    const t = this.typescript;
    if (t.isImportDeclaration(node) && t.isStringLiteral(node.moduleSpecifier)) {
      this.clause(node.importClause, moduleName(node.moduleSpecifier.text));
    } else if (t.isImportEqualsDeclaration(node) && t.isExternalModuleReference(node.moduleReference) && t.isStringLiteralLike(node.moduleReference.expression)) {
      this.taken.set(node.name.text, { module: moduleName(node.moduleReference.expression.text), name: '' });
    } else if (t.isVariableDeclaration(node) && node.initializer !== undefined) {
      const module = this.loaded(node.initializer);
      if (module !== null) {
        this.binding(node.name, moduleName(module));
      }
    }
  }

  private clause(clause: ts.ImportClause | undefined, module: string): void {
    if (clause?.name !== undefined) {
      this.taken.set(clause.name.text, { module, name: '' });
    }
    if (clause?.namedBindings === undefined) {
      return;
    }
    if (this.typescript.isNamespaceImport(clause.namedBindings)) {
      this.taken.set(clause.namedBindings.name.text, { module, name: '' });
    } else {
      clause.namedBindings.elements.forEach(({ name, propertyName }) => this.taken.set(name.text, { module, name: (propertyName ?? name).text }));
    }
  }

  private binding(name: ts.BindingName, module: string): void {
    const t = this.typescript;
    if (t.isIdentifier(name)) {
      this.taken.set(name.text, { module, name: '' });
    } else if (t.isObjectBindingPattern(name)) {
      for (const one of name.elements) {
        if (t.isIdentifier(one.name)) {
          this.taken.set(one.name.text, { module, name: one.propertyName !== undefined && t.isIdentifier(one.propertyName) ? one.propertyName.text : one.name.text });
        }
      }
    }
  }

  /** The module of `require('m')` and `await import('m')`; null = something else. */
  private loaded(value: ts.Expression): string | null {
    const t = this.typescript;
    const call = t.isAwaitExpression(value) ? value.expression : value;
    if (!t.isCallExpression(call) || !(call.expression.kind === t.SyntaxKind.ImportKeyword || (t.isIdentifier(call.expression) && call.expression.text === 'require'))) {
      return null;
    }
    const [first] = call.arguments;
    return first !== undefined && t.isStringLiteralLike(first) ? first.text : null;
  }
}
