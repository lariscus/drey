import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { endRecordedShells, parseRecord, type ShellSweepPorts, type ShellSweepResult } from '../../plugins/terminal/main/leftover-shells';
import { nodeShellSweepPorts } from '../../plugins/terminal/main/process-list';

/**
 * The shells a launch left behind (D-335). A terminal test starts a real shell in its vault under
 * `test-results/`; one that outlived its Drey kept that folder as its working directory, so nobody could remove it,
 * and every later Playwright start sat 13 minutes in its output-dir cleanup.
 *
 * Each launch names a record file (`DREY_TERMINAL_SHELL_RECORD`, written by the terminal plugin's `shell-record.ts`)
 * in which every shell it started is one line. The proof that a process is one of them (`classifyLeftover`) and the
 * process listing are the terminal plugin's own (`plugins/terminal/main/leftover-shells.ts`, `process-list.ts`), the
 * same the plugin runs at Drey's next start after a hard kill (D-334); this file only finds the suite's records.
 */

export { classifyLeftover, endRecordedShells, parseRecord } from '../../plugins/terminal/main/leftover-shells';
export type { LeftoverVerdict, ProcessInfo, RecordedShell, ShellSweepPorts, ShellSweepResult } from '../../plugins/terminal/main/leftover-shells';
export { nodeShellSweepPorts } from '../../plugins/terminal/main/process-list';
export { SHELL_RECORD_ENV } from '../../plugins/terminal/main/shell-record';

export const SHELL_RECORD_DIR = path.join(os.tmpdir(), 'drey-e2e-shells');

/** The fixture's teardown: ends what its launch left and removes the record (kept while something was skipped). */
export function endLaunchShells(recordFile: string, log: (line: string) => void, ports: ShellSweepPorts = nodeShellSweepPorts): ShellSweepResult {
  let text: string;
  try {
    text = fs.readFileSync(recordFile, 'utf8');
  } catch {
    return { ended: [], skipped: [] };
  }
  const result = endRecordedShells(parseRecord(text), ports);
  if (result.ended.length > 0) {
    log(`e2e shell sweep: ended ${result.ended.length} process(es) a launch left behind (${result.ended.join(', ')}) -- the terminal plugin should have ended them (D-335)`);
  }
  for (const line of result.skipped) {
    log(`  shell sweep skipped ${line}`);
  }
  if (result.skipped.length === 0) {
    fs.rmSync(recordFile, { force: true });
  }
  return result;
}

/** Before and after a run: every record an earlier launch left (an aborted run never reaches its teardown). */
export function sweepLeftoverShells(log: (line: string) => void, dir: string = SHELL_RECORD_DIR, ports: ShellSweepPorts = nodeShellSweepPorts): ShellSweepResult {
  const ended: string[] = [];
  const skipped: string[] = [];
  let names: string[];
  try {
    names = fs.readdirSync(dir).filter((name) => name.endsWith('.jsonl'));
  } catch {
    return { ended, skipped };
  }
  for (const name of names) {
    const result = endLaunchShells(path.join(dir, name), log, ports);
    ended.push(...result.ended);
    skipped.push(...result.skipped);
  }
  return { ended, skipped };
}
