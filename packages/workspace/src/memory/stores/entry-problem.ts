/** Why the file of a project entry must not be written over, or would not give the same words back. Pure. */
import { frontmatterProblem, problemText } from '../../../../../shared/frontmatter-problem';
import type { MemoryEntry } from '../memory-entry';
import { insightText, parseMemoryEntry, serializeMemoryEntry } from '../memory-file';

/** The marks git leaves around two versions it could not join, in their order; each begins its line. */
const MARKS = [/^<{7}(?: |$)/, /^={7}$/, /^>{7}(?: |$)/] as const;

/** The line, counted from 0, where git's three marks begin; -1 when they are not all there, one after the other. */
function conflictAt(text: string): number {
  let first = -1;
  let next = 0;
  for (const [at, line] of text.split(/\r?\n/).entries()) {
    if (MARKS[0].test(line)) {
      [first, next] = [at, 1];
    } else if (next > 0 && MARKS[next]!.test(line)) {
      next += 1;
      if (next === MARKS.length) {
        return first;
      }
    }
  }
  return -1;
}

/** Why an entry's file does not read, as `line 3 (…)`: its header, or two versions that git could not join. Null when it reads. */
export function entryProblem(raw: string): string | null {
  const text = insightText(raw);
  const above = raw.slice(0, raw.length - text.length).split('\n').length - 1;
  const conflict = conflictAt(text);
  const problem = conflict === -1 ? frontmatterProblem(text) : { line: conflict + 1, why: 'Git could not join two versions' };
  return problem === null ? null : problemText({ ...problem, line: problem.line + above });
}

const wordsOf = ({ title, body, roles, source }: MemoryEntry): string => JSON.stringify([title, body, roles ?? null, source.kind, source.ticket ?? null, source.run ?? null, source.date]);

/** Why the entry must not be written: its file would not give back the same words. Null when it does. */
export function unsavable(entry: MemoryEntry): string | null {
  if (conflictAt(entry.body) !== -1) {
    return 'the text holds the three marks that git leaves where it could not join two versions (<<<<<<<, =======, >>>>>>>), each at the start of a line, so its file would count as broken: put a word before one of them, nothing was changed';
  }
  const file = new TextDecoder().decode(new TextEncoder().encode(serializeMemoryEntry(entry)));
  const same = entryProblem(file) === null && wordsOf(parseMemoryEntry(entry.id, file, entry.source.date)) === wordsOf(entry);
  return same ? null : 'the text would not come back from its file as it is: leave out unusual characters, nothing was changed';
}
