/** The icon names of the app, read from where the app keeps them: the keys of `ICONS` in `src/app/icons/icon.ts`. */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const SOURCE = 'src/app/icons/icon.ts';

export function iconNames(repoRoot) {
  const source = ts.createSourceFile(SOURCE, readFileSync(path.join(repoRoot, SOURCE), 'utf8'), ts.ScriptTarget.Latest);
  const declarations = source.statements.filter(ts.isVariableStatement).flatMap((statement) => [...statement.declarationList.declarations]);
  const icons = declarations.find((declaration) => declaration.name.getText(source) === 'ICONS')?.initializer;
  if (!icons || !ts.isObjectLiteralExpression(icons)) throw new Error(`${SOURCE} no longer holds the object ICONS: correct scripts/dev-kit/icon-names.mjs`);
  return icons.properties.map((property) => property.name.text);
}
