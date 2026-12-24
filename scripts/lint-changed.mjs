/** What `npm run lint -- --changed` looks at. The rule is that of `test:affected` (`lintStep` in `test-affected-plan.mjs`). */
import { existsSync } from 'node:fs';
import path from 'node:path';
import { changedSince, git, resolveBaseChoice } from './changed-files.mjs';
import { isLinted } from './lint-plan.mjs';
import { promiseShapedChange } from './test-affected-change.mjs';
import { buildImportGraph } from './test-affected-graph.mjs';

/** The changed files that are linted, and who imports one of `promised`. */
export function withImporters(changed, promised, importersOf) {
  return [...new Set([...changed, ...promised.flatMap(importersOf)])].sort();
}

/** The files to lint since `base` (none: the fork point of the branch). */
export function changedForLint(root, base) {
  const choice = resolveBaseChoice(root, base);
  if (choice === null) throw new Error('lint: no branch to compare with; name a base');
  const isThere = (file) => isLinted(file) && existsSync(path.join(root, file));
  const changed = [...changedSince(root, choice.base).changed].filter(isThere);
  const promised = changed.filter((file) => promiseShapedChange((...args) => git(root, ...args), choice.base, file));
  return withImporters(changed, promised, promised.length > 0 ? buildImportGraph(root).importersOf : () => []).filter(isThere);
}
