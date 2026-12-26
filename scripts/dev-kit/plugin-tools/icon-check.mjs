/**
 * The icon names a plugin's window side writes down, held against Drey's set. Drey does not refuse an unknown name, it
 * shows something else in its place, so what is found here is a warning. A name is read where it stands as text:
 * `icon: 'x'` and `ui.icon('x')`; one that is put together at run time is not seen.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

export const ICON_LIST = '.drey-docs/authoring/icons.md';
/** What could be meant as an icon name; an emoji or a path under `icon:` is something else. */
const NAME = /^[a-z][a-z0-9-]*$/;

/** One sentence per place in `files` that names an icon outside `known`. */
export function iconWarnings(files, known) {
  const names = new Set(known);
  return files.flatMap((file) => {
    const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
    const shown = path.relative(process.cwd(), file).replaceAll('\\', '/');
    return iconTexts(source)
      .filter(({ text }) => NAME.test(text) && !names.has(text))
      .map((node) => `${shown}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}: ${sentence(node.text, known)}`);
  });
}

function sentence(name, known) {
  const near = nearNames(name, known);
  const meant = near.length > 0 ? ` Near: ${near.join(', ')}.` : '';
  return `"${name}" is not an icon of Drey. Drey shows a letter, another icon or nothing in its place.${meant} The names are listed in ${ICON_LIST}.`;
}

/** The string literals that stand where an icon is named. */
function iconTexts(source) {
  const found = [];
  const visit = (node) => {
    if (ts.isPropertyAssignment(node) && node.name.getText(source) === 'icon') found.push(...literals(node.initializer));
    if (ts.isCallExpression(node) && /(?:^|\.)ui\??\.icon$/.test(node.expression.getText(source)) && node.arguments[0]) found.push(...literals(node.arguments[0]));
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

/** The literals `node` can turn out to be: itself, the branches of a choice, the fallback of `??` and `||`. */
function literals(node) {
  if (ts.isStringLiteralLike(node)) return [node];
  if (ts.isConditionalExpression(node)) return [...literals(node.whenTrue), ...literals(node.whenFalse)];
  if (ts.isBinaryExpression(node) && ['??', '||'].includes(node.operatorToken.getText())) return [...literals(node.left), ...literals(node.right)];
  if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node)) return literals(node.expression);
  return [];
}

/** At most three names that share a word with `name` or differ from it by two letters at most, the closest first. */
function nearNames(name, known) {
  const words = new Set(name.split('-'));
  return known
    .map((candidate) => ({ candidate, distance: distanceOf(name, candidate), shared: candidate.split('-').some((word) => words.has(word)) }))
    .filter(({ distance, shared }) => shared || distance <= 2)
    .sort((a, b) => a.distance - b.distance || a.candidate.localeCompare(b.candidate))
    .slice(0, 3)
    .map(({ candidate }) => candidate);
}

/** Letters to add, drop or change from `a` to `b`. */
function distanceOf(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next.push(Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)));
    row = next;
  }
  return row[b.length];
}
