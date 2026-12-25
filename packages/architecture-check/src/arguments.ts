import { parseArgs } from 'node:util';
import { CheckStopped } from './check-stopped';

export interface CheckCall {
  readonly repo: string;
  /** The branch the change goes to. */
  readonly base: string;
  readonly head: string;
  /** The file with the confirmed change; null = none was confirmed. */
  readonly plan: string | null;
  /** The rules file, from the top of the repository; null = the usual place. */
  readonly rules: string | null;
}

export const USAGE = `architecture-check --base <commit> [--head <commit>] [--repo <folder>]
                   [--plan <change.md>] [--rules <path in the repository>] [--json]

Says whether the code of a branch still is as the architecture says and as a change was confirmed.

  --base   the branch the change goes to, or a commit of it
  --head   the last commit of the change; without it HEAD
  --repo   the folder of the repository; without it this folder
  --plan   the confirmed change (specs/architecture-change.md); without it every stop is refused
  --rules  the rules file, read as --base has it; without it docs/architecture/change-rules.yaml
  --json   the answer for a program

Exit code: 0 as confirmed or nothing to confirm, 1 differs, 2 not proven, 3 could not run.`;

const OPTIONS = {
  repo: { type: 'string' },
  base: { type: 'string' },
  head: { type: 'string' },
  plan: { type: 'string' },
  rules: { type: 'string' },
  json: { type: 'boolean' },
  help: { type: 'boolean' },
} as const;

/** The call, or null when only the help is wanted. An empty value is a variable nobody filled, never "none". */
export function callOf(args: readonly string[]): CheckCall | null {
  const { help, repo = '.', base, head = 'HEAD', plan, rules } = read(args);
  if (help === true) {
    return null;
  }
  if (base === undefined) {
    throw new CheckStopped('could_not_run', '--base is missing. --help shows the call.');
  }
  for (const [name, value] of Object.entries({ repo, base, head, plan, rules })) {
    if (value?.trim() === '') {
      throw new CheckStopped('could_not_run', `--${name} is empty.`);
    }
  }
  return { repo, base, head, plan: plan ?? null, rules: rules?.replaceAll('\\', '/').replace(/^(\.\/)+/, '') ?? null };
}

function read(args: readonly string[]): ReturnType<typeof parseArgs<{ options: typeof OPTIONS }>>['values'] {
  try {
    return parseArgs({ args: [...args], options: OPTIONS }).values;
  } catch (error) {
    throw new CheckStopped('could_not_run', error instanceof Error ? error.message : String(error));
  }
}
