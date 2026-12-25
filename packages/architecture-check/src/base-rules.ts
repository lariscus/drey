import type { ArchitectureRule } from '../../../shared/architecture-levels';
import { parseRules } from '../../../shared/architecture-levels/rules-file';
import { CheckStopped } from './check-stopped';
import type { Repository, Span } from './repository';

/** Where the rules lie when the call names no place. */
export const RULES_FILE = 'docs/architecture/change-rules.yaml';

export interface FollowedRules {
  readonly rules: readonly ArchitectureRule[];
  /** The rules file, when the branch makes another thing of it. */
  readonly changed: string | null;
  /** What cannot be read of the rules as the branch leaves them: merged like this, they would fail every later change. */
  readonly unread: readonly string[];
  readonly notes: readonly string[];
}

/**
 * The rules a change is weighed by, as the branch it goes to has them now. A branch cannot loosen its own check, and one
 * that began before a rule was written is held to it as well. What the branch does to the file counts after the merge,
 * and needs a confirmation: every later change is weighed by it.
 */
export async function rulesOf(repository: Repository, { target, fork, head }: Span, given: string | null): Promise<FollowedRules> {
  const file = given ?? RULES_FILE;
  const at = async (commit: string): Promise<RulesThere> => ({ entry: (await repository.entries(commit, file)).join('\0'), text: (await repository.texts(commit, file, (name) => name === file)).get(file) });
  const [now, before, after] = [await at(target), await at(fork), await at(head)];
  if (given !== null && now.entry === '' && after.entry === '') {
    throw new CheckStopped('could_not_run', `There is no rules file ${file}, neither in the base nor in the branch.`);
  }
  const [followed, left] = [read(now, file), read(after, file).problems];
  return {
    rules: followed.rules,
    changed: before.entry === after.entry ? null : file,
    unread: left,
    notes: [
      ...followed.problems.filter((problem) => !left.includes(problem)).map((problem) => `This does not count: ${problem}`),
      ...(before.entry === after.entry ? [] : [`The branch changes ${file}. That counts after the merge, not for this check.`]),
    ],
  };
}

/** What a commit has in the place of the rules file; `entry` is empty when that is nothing. */
interface RulesThere {
  readonly entry: string;
  readonly text: string | undefined;
}

function read({ entry, text }: RulesThere, file: string): { readonly rules: readonly ArchitectureRule[]; readonly problems: readonly string[] } {
  if (text === undefined) {
    return { rules: [], problems: entry === '' ? [] : [`${file} is a link or a folder, no file`] };
  }
  try {
    const { rules, refused } = parseRules(text);
    return { rules, problems: refused.map((reason) => `${file}, ${reason}`) };
  } catch (error) {
    return { rules: [], problems: [`${file}: ${error instanceof Error ? error.message : String(error)}`] };
  }
}
