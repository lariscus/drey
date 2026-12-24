import { sweepLeftoverEngines } from './fixtures/engine-sweep';
import { sweepLeftoverShells } from './fixtures/shell-sweep';

/**
 * After the last spec: the same sweeps, so a run that was interrupted
 * (Playwright still runs this on Ctrl+C) or whose fixture teardown was cut
 * off leaves no engine and no shell behind. Whatever still escapes, the next
 * run's preflight catches.
 */
export default function globalTeardown(): void {
  sweepLeftoverEngines({ log: (line) => console.log(line) });
  sweepLeftoverShells((line) => console.log(line));
}
