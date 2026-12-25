import { withNamedSigns } from '../../../shared/architecture-change';
import type { BuiltItem } from '../../../shared/architecture-change/built';
import type { CheckAnswer } from './architecture-check';
import type { CheckStopped, Verdict } from './check-stopped';

/** Counts up when a program that reads the answer has to know. */
const FORMAT = 1;
/** So many lines are shown of what decides nothing. */
const SHOWN = 15;

/** What does not decide is cut; `title` has the number of all. */
interface Section {
  readonly title: string;
  readonly lines: readonly string[];
  readonly isCut?: true;
}

const isStop = ({ standing, level }: BuiltItem): boolean => standing === 'not_planned' && level === 'stop';
const count = (many: number, one: string, more: string): string => `${many} ${many === 1 ? one : more}`;

/** The answer for a person: the verdict in the first line, then what it rests on. */
export function textOf(answer: CheckAnswer): string {
  const { items, unread, beside, notes, base, head, planned } = answer;
  const of = (standing: BuiltItem['standing']): readonly BuiltItem[] => items.filter((item) => item.standing === standing);
  const lines = (chosen: readonly BuiltItem[]): readonly string[] => chosen.map((item) => lineOf(item, answer));
  const sections: readonly Section[] = [
    { title: planned === null ? 'Needs a confirmed change' : 'Not in the confirmed change', lines: lines(items.filter(isStop)) },
    { title: 'Confirmed, but not in the code', lines: lines(of('missing')) },
    { title: 'Confirmed, but not proven', lines: lines(of('not_proven')) },
    { title: 'Changed, but not read, or not whole', lines: unread },
    { title: 'As confirmed', lines: lines(of('as_confirmed')) },
    { title: 'Also changed, needs no confirmation', lines: lines(of('not_planned').filter((item) => !isStop(item))), isCut: true },
    { title: 'Not read and no part of the product by its place, decides nothing', lines: beside, isCut: true },
    { title: 'Notes', lines: notes },
  ];
  const shown = sections.filter(({ lines: all }) => all.length > 0).flatMap(({ title, lines: all, isCut }) => {
    const some = isCut === true ? all.slice(0, SHOWN) : all;
    return ['', `${title} (${all.length}):`, ...some.map((line) => `  - ${line}`), ...(some.length < all.length ? [`  and ${all.length - some.length} more, --json has them all`] : [])];
  });
  return `${[headline(answer), `Compared ${base.slice(0, 10)} with ${head.slice(0, 10)}.`, ...shown].map(forScreen).join('\n')}\n`;
}

/** The answer for a program. `base` is the commit the change was measured from. */
export function jsonOf({ verdict, base, head, planned, items, unread, beside, notes, lineOf: lineAt }: CheckAnswer): string {
  return forLog({ format: FORMAT, verdict, base, head, planned, items: items.map(({ line, ...item }) => ({ ...item, line: lineAt(item), planLine: line === 0 ? null : line })), unread, beside, notes });
}

export const stoppedText = ({ verdict, message }: CheckStopped): string => `${forScreen(`${verdict === 'not_proven' ? 'Not proven' : 'Could not run'}: ${message}`)}\n`;
export const stoppedJson = ({ verdict, message }: CheckStopped): string => forLog({ format: FORMAT, verdict: verdict satisfies Verdict, reason: message });

function headline({ verdict, planned, items, unread }: CheckAnswer): string {
  const [stops, missing, open] = [items.filter(isStop).length, items.filter(({ standing }) => standing === 'missing').length, items.filter(({ standing }) => standing === 'not_proven').length];
  switch (verdict) {
    case 'differs': {
      const stop = planned === null ? count(stops, 'change needs a confirmation', 'changes need a confirmation') : count(stops, 'change was not confirmed', 'changes were not confirmed');
      return `Differs: ${[...(stops > 0 ? [stop] : []), ...(missing > 0 ? [`${count(missing, 'confirmed line is', 'confirmed lines are')} not in the code`] : [])].join(', ')}.`;
    }
    case 'not_proven': {
      const reasons = [...(open > 0 ? [`${count(open, 'confirmed line', 'confirmed lines')} the code cannot prove`] : []), ...(unread.length > 0 ? [`${count(unread.length, 'thing', 'things')} nobody read`] : [])];
      return `Not proven: ${reasons.length === 0 ? 'the confirmed change has no line about code' : reasons.join(', ')}.`;
    }
    default:
      return planned === 'changes' ? 'As confirmed: the code has what was confirmed, and nothing else that needs it.' : 'Nothing to confirm: no change asks for it.';
  }
}

function lineOf(item: BuiltItem, { lineOf: lineAt }: CheckAnswer): string {
  const line = lineAt(item);
  const where = item.place === '' || item.place === item.name ? '' : ` in ${item.place}${line === null ? '' : `:${line}`}`;
  const said = [item.seen, ...(item.mentioned === undefined ? [] : [`A sentence of the plan contains the name: "${item.mentioned}"`])].filter((text) => text !== '').join('. ');
  return `${item.kind.replaceAll('-', ' ')} ${item.label ?? item.name}${where}${said === '' ? '' : `: ${said}`}${item.line === 0 ? '' : ` (line ${item.line} of the confirmed change)`}`;
}

/**
 * The names come from the branch that is checked, and build servers take orders from the log they are given: a line with
 * `##vso[` or `##[` in it, or one that begins with `::`. A line break in a name makes no line of its own either, and
 * a sign that steers a terminal is written out.
 */
const forScreen = (line: string): string => withNamedSigns(line).replace(/#(?=#)/g, '# ');
const escaped = (sign: string): string => sign.split('').map((unit) => `\\u${unit.charCodeAt(0).toString(16).padStart(4, '0')}`).join('');
const forLog = (answer: object): string => `${JSON.stringify(answer, null, 2).replace(/#(?=#)|(?!\n)[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\u2028\u2029]/gu, escaped)}\n`;
