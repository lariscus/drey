import { CodeFactsProgram, type CodeFactsFiles } from '../../code-facts/src';
import { ArchitectureCheck } from './architecture-check';
import { callOf, USAGE } from './arguments';
import { CheckStopped, EXIT } from './check-stopped';
import { jsonOf, stoppedJson, stoppedText, textOf } from './report';

/** What the reader of code was tried with; an older Node does not know all it is started with. */
const OLDEST_NODE = 24;

export interface CheckOutput {
  readonly code: number;
  readonly text: string;
}

/** One run of the command: it never fails, and whatever goes wrong is no 0. */
export async function runCheck(args: readonly string[], files: CodeFactsFiles, signal: AbortSignal): Promise<CheckOutput> {
  const isJson = args.includes('--json');
  try {
    const call = callOf(args);
    if (call === null) {
      return { code: 0, text: `${USAGE}\n` };
    }
    if (Number(process.versions.node.split('.')[0]) < OLDEST_NODE) {
      throw new CheckStopped('could_not_run', `This needs Node ${OLDEST_NODE} or newer, and this is ${process.versions.node}.`);
    }
    const answer = await new ArchitectureCheck(new CodeFactsProgram(files), signal).run(call);
    return { code: EXIT[answer.verdict], text: isJson ? jsonOf(answer) : textOf(answer) };
  } catch (error) {
    const stopped = error instanceof CheckStopped ? error : new CheckStopped('could_not_run', error instanceof Error ? error.message : String(error));
    return { code: EXIT[stopped.verdict], text: isJson ? stoppedJson(stopped) : stoppedText(stopped) };
  }
}
