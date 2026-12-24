/** The names a module exports, `export *` followed: tells whether a barrel can stand in for a file behind it. */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { targetOf } from './consumers.mjs';

export class ModuleNames {
  #known = new Map();

  constructor(repoRoot) {
    this.repoRoot = repoRoot;
  }

  of(file) {
    const known = this.#known.get(file);
    if (known) return known;
    const names = new Set();
    this.#known.set(file, names); // before the walk: two barrels may name each other
    const source = ts.createSourceFile(file, readFileSync(path.join(this.repoRoot, file), 'utf8'), ts.ScriptTarget.Latest, true);
    for (const statement of source.statements) {
      if (ts.isExportDeclaration(statement)) this.#addExports(file, statement, names);
      else if (ts.canHaveModifiers(statement) && ts.getModifiers(statement)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) addDeclared(statement, names);
    }
    return names;
  }

  #addExports(file, statement, names) {
    const clause = statement.exportClause;
    if (!clause) for (const name of this.of(targetOf(this.repoRoot, file, statement.moduleSpecifier.text))) names.add(name);
    else if (ts.isNamedExports(clause)) for (const element of clause.elements) names.add(element.name.text);
    else names.add(clause.name.text);
  }

  /** The nearest barrel above `file` that exports all of `names`, or null. */
  barrelFor(file, names) {
    if (names === null) return null;
    for (let dir = path.posix.dirname(file); dir.includes('/'); dir = path.posix.dirname(dir)) {
      const barrel = `${dir}/index.ts`;
      if (existsSync(path.join(this.repoRoot, barrel))) return names.every((name) => this.of(barrel).has(name)) ? barrel : null;
    }
    return null;
  }
}

function addDeclared(statement, names) {
  if (ts.isVariableStatement(statement)) for (const { name } of statement.declarationList.declarations) names.add(name.getText());
  else if (statement.name) names.add(statement.name.text);
}
