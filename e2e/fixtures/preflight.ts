import * as path from 'node:path';
import { sweepLeftoverEngines } from './engine-sweep';
import { heldEntries, heldMessage } from './output-dir-check';
import { sweepLeftoverShells } from './shell-sweep';

/**
 * What must happen before Playwright clears `test-results/` (D-335): that clearing is the first thing
 * a run does, before `globalSetup`, so this runs while `playwright.config.ts` is loaded in the runner process --
 * never in a worker (no `test` argument), never for `--list`.
 *
 * 1. End the Drey Services (D-43) and the shells an earlier run left behind, each only when provably the suite's.
 * 2. If a `test-results/` entry is still held open, stop the run now with the folder's name. Failing beats warning:
 *    Playwright would otherwise spend about 13 minutes retrying and then run with a stale folder, and the next run
 *    the same; what still holds it is not the suite's to end, so only the person running can.
 */
export function isRunnerTestCommand(argv: readonly string[]): boolean {
  const args = argv.slice(2);
  return args[0] === 'test' && !args.includes('--list');
}

export function preflight(outputDir: string, log: (line: string) => void = (line) => console.log(line)): void {
  sweepLeftoverEngines({ log });
  sweepLeftoverShells(log);
  const held = heldEntries(outputDir);
  if (held.length > 0) {
    throw new Error(heldMessage(path.relative(process.cwd(), outputDir) || outputDir, held));
  }
}
