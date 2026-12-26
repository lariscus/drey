/**
 * Which of the paths given to `npm run test:plugin` name no spec of its suite, and which command covers them
 * (`test-plugin.mjs`). vitest runs what the other paths match and says nothing of one that matches nothing.
 */
import path from 'node:path';
import { createVitest, parseCLI } from 'vitest/node';
import { SUITES, specPath } from './test-app-plan.mjs';

/** The filters of a vitest command line that match no spec file of `config`. */
export async function withoutSpecs(args, { repoRoot, config }) {
  const { filter } = parseCLI(['vitest', 'run', ...args]);
  const vitest = await createVitest('test', { root: repoRoot, config: path.join(repoRoot, config), watch: false });
  try {
    const missed = [];
    for (const one of filter) {
      if ((await vitest.globTestSpecifications([one])).length === 0) missed.push(one);
    }
    return missed;
  } finally {
    await vitest.close();
  }
}

/** What `test:plugin` says of a path without a spec in its suite. */
export function noSpecMessage(scope, repoRoot, suites = SUITES) {
  const said = `"${scope}" matches no spec of test:plugin, nothing ran.`;
  const rel = specPath(scope, repoRoot);
  const under = (folder) => `${rel}/`.startsWith(folder) || folder.startsWith(`${rel}/`);
  if (rel !== null && suites.some(({ folder }) => under(folder))) {
    return `${said} Its specs are an Angular suite's: npm run test:app -- ${rel.endsWith('.spec.ts') ? rel : `<a *.spec.ts under ${rel}>`}`;
  }
  if (rel !== null && under('e2e/')) {
    return `${said} The specs of the built app are Playwright's: npm run e2e:run -- ${rel}`;
  }
  return said;
}
