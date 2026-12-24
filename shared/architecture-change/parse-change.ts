import { findingOf, type Finding, type FindingKind } from './findings';
import { readMarkdownPage, withoutEnd, type MarkdownPage, type PageHeading } from './markdown-page';
import { componentOf, decisionOf, edgeOf, entriesIn, itemOf, memberItemOf, type Entry } from './parse-items';
import { END, pageMarks, stepsOf } from './parse-pages';
import type { PlannedChange, PlannedItem } from './planned-change';

export const CHAPTER = 'Architecture change';
const KEYS = ['status', 'verdict', 'why', 'new', 'edge', 'change', 'gone', 'decision'];
/** These stand there once. */
const SINGLE = ['status', 'verdict', 'why'];

/**
 * Reads a planned change out of a Markdown text (`specs/architecture-change.md`), which may hold other chapters. It
 * always answers: what cannot be read stands in `findings`, and nothing is passed over in silence.
 */
export function parseChange(text: string): PlannedChange {
  const page = readMarkdownPage(text.replace(/^\uFEFF/, ''));
  const chapters = page.headings.filter((heading) => heading.text.toLowerCase() === CHAPTER.toLowerCase());
  const [chapter] = chapters;
  if (chapter === undefined) {
    return { ...changeFrom([], []), findings: [findingOf('no_chapter', 1)] };
  }
  const { marks, hidden } = pageMarks(page);
  const next = page.headings.find(({ at }) => at > chapter.at)?.at ?? page.lines.length;
  const first = marks.find(({ at }) => at > chapter.at)?.at ?? page.lines.length;
  const own = first <= next ? marks.filter(({ at }) => at > chapter.at) : [];
  const end = own.find(({ text: mark }) => mark === END)?.at ?? (own.length > 0 ? page.lines.length : next);
  const rows = entriesIn(page.lines.map(withoutEnd), chapter.at + 1, Math.min(first, next));
  const { steps, findings } = stepsOf(page, own);
  const change = changeFrom(rows.entries, [
    ...chapterFindings(page, chapters),
    ...rows.findings,
    ...hidden.filter(({ at }) => at > chapter.at && at < end).map((mark) => findingOf('hidden_page', mark.at + 1, { name: mark.text })),
    ...marks.filter((mark) => !own.includes(mark)).map((mark) => findingOf('stray_page', mark.at + 1, { name: mark.text })),
    ...findings,
  ]);
  const read = { ...change, title: titleAbove(page, chapter), pages: steps };
  return { ...read, findings: [...read.findings, ...verdictFindings(read, chapter.at + 1)].sort((a, b) => a.line - b.line) };
}

const titleAbove = ({ headings }: MarkdownPage, { at }: PageHeading): string => headings.find((one) => one.level === 1 && one.at < at)?.text ?? '';

function chapterFindings({ lines }: MarkdownPage, [chapter, second]: readonly PageHeading[]): readonly Finding[] {
  const written = withoutEnd(lines[chapter?.at ?? 0] ?? '').trim();
  return [
    ...(written === `### ${CHAPTER}` ? [] : [findingOf('loose_form', (chapter?.at ?? 0) + 1, { name: written })]),
    ...(second === undefined ? [] : [findingOf('two_chapters', second.at + 1)]),
  ];
}

function changeFrom(entries: readonly Entry[], before: readonly Finding[]): PlannedChange {
  const findings = [...before];
  const note = (kind: FindingKind, { line }: Entry, name: string, other?: string): void => {
    findings.push(findingOf(kind, line, { name, ...(other === undefined ? {} : { other }) }));
  };
  const of = (key: string): readonly Entry[] => entries.filter((entry) => entry.key === key);
  const each = <T>(own: readonly Entry[], read: (entry: Entry) => T | null): readonly T[] =>
    own.flatMap((entry) => {
      const found = read(entry);
      if (found === null) {
        note('unreadable', entry, `${entry.key}: ${entry.value}`);
      }
      return found === null ? [] : [found];
    });
  const one = <T extends string>(key: string, values: readonly T[]): T | null => {
    const [entry] = of(key);
    const value = values.find((known) => known === entry?.value.toLowerCase().replace(/\.$/, ''));
    if (entry !== undefined && value === undefined) {
      note('unknown_value', entry, key, entry.value);
    }
    return value ?? null;
  };
  entries.filter(({ key }) => !KEYS.includes(key)).forEach((entry) => note('unknown_key', entry, entry.key));
  SINGLE.forEach((key) => of(key).slice(1).forEach((entry) => note('said_twice', entry, key)));
  const isMember = (entry: Entry): boolean => memberItemOf(entry) !== null;
  const change = {
    title: '',
    status: one('status', ['planned', 'example']) ?? 'planned',
    verdict: one('verdict', ['fits', 'changes']),
    why: of('why')[0]?.value ?? '',
    newComponents: each(of('new').filter((entry) => !isMember(entry)), componentOf),
    newMembers: each(of('new').filter(isMember), memberItemOf),
    edges: each(of('edge'), edgeOf),
    changed: each(of('change'), itemOf),
    gone: each(of('gone'), itemOf),
    decisions: each(of('decision'), decisionOf),
    pages: [],
  };
  const silent = ({ text }: PlannedItem): boolean => text === '';
  [...change.changed, ...change.newMembers].filter(silent).forEach(({ target, line }) => findings.push(findingOf('says_nothing', line, { name: target })));
  return { ...change, findings };
}

/** Whether verdict, reason and lines go together. */
function verdictFindings({ verdict, why, findings, ...change }: PlannedChange, line: number): readonly Finding[] {
  const { newComponents, newMembers, edges, changed, gone, pages } = change;
  const items = [newComponents, newMembers, edges, changed, gone, pages].some((list) => list.length > 0);
  const found: FindingKind[] = [];
  if (verdict === null && !findings.some(({ kind, names }) => kind === 'unknown_value' && names.name === 'verdict')) {
    found.push('no_verdict');
  }
  if (why === '') {
    found.push('no_why');
  }
  if (verdict === 'fits' && items) {
    found.push('fits_with_items');
  }
  // A line that could not be read was meant to say something.
  if (verdict === 'changes' && !items && !findings.some(({ weight }) => weight === 'refused')) {
    found.push('changes_without_items');
  }
  return found.map((kind) => findingOf(kind, line));
}
