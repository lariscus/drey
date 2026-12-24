import { sweepLeftoverEngines } from './fixtures/engine-sweep';
import { sweepLeftoverShells } from './fixtures/shell-sweep';

/**
 * Before the first spec: end the engines and shells a previous run left behind and remove their homes (an aborted
 * run never reaches its own teardown -- D-43, D-335). `e2e/fixtures/preflight.ts` already did this before
 * Playwright cleared `test-results/`; this pass is the safety net for a run started in a way the preflight missed.
 */
export default function globalSetup(): void {
  sweepLeftoverEngines({ log: (line) => console.log(line) });
  sweepLeftoverShells((line) => console.log(line));
}
