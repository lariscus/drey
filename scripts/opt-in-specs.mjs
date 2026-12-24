/**
 * Specs that do not run every time, because they need a program of somebody else. This file knows only that there can
 * be such specs: when they run and what is said about it stands in `opt-in-specs.hook.mjs`, if the repository has one.
 * Without that file nothing is left out and nothing is said.
 *
 * The hook exports
 *   isOptIn(file)               whether a spec is one of them
 *   deciderOf(repoRoot, graph)  `(changed, reachable) => decision` for the plan of `test:affected`
 *   openRun(repoRoot, options)  one run of vitest: `{ env, note, line(), close() }`. `options` is one of `{ full: true }`
 *                               (the full test), `{ filters, scope? }` (a command line) or `{ decision, all }` (a plan)
 */
import { existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HOOK = fileURLToPath(new URL('./opt-in-specs.hook.mjs', import.meta.url));

const NO_RUN = { env: {}, note: null, line: () => null, close: () => undefined };
const NONE = { isOptIn: () => false, deciderOf: () => () => null, openRun: () => NO_RUN };

/** The hook of the repository, or one that has no such spec. */
export async function loadOptInSpecs(hook = HOOK) {
  return existsSync(hook) ? import(pathToFileURL(hook).href) : NONE;
}

/** The positional filters of a vitest command line (the values of flags that take one are not filters). */
export function vitestFilters(args) {
  const VALUED = new Set(['-t', '--testNamePattern', '--project', '--config', '-c', '--reporter', '--outputFile', '--root', '-r', '--dir', '--shard', '--pool', '--maxWorkers', '--environment']);
  const out = [];
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg.startsWith('-')) {
      if (VALUED.has(arg)) i += 1;
      continue;
    }
    out.push(arg.replace(/\\/g, '/'));
  }
  return out;
}
