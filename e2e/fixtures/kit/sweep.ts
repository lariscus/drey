import { sweepLeftoverEngines } from '../engine-sweep';
import { sweepLeftoverShells } from '../shell-sweep';

/**
 * `globalSetup` and `globalTeardown` of a suite: ends the services and shells an earlier run left behind (a run that is
 * cut off never reaches its own teardown), each only when it is provably the suite's.
 */
export default function sweep(): void {
  sweepLeftoverEngines({ log: (line) => console.log(line) });
  sweepLeftoverShells((line) => console.log(line));
}
