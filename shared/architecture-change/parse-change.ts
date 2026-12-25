import { findingOf, type Finding, type FindingKind } from './findings';
import { MOST_TEXT, readMarkdownPage, withoutEnd, type MarkdownPage, type PageHeading } from './markdown-page';
import { askOf, componentOf, decisionOf, edgeOf, entriesIn, FORMS, itemOf, memberItemOf, type Entry } from './parse-items';
import { endMark, firstMark, PageTexts, strayMarks } from './parse-pages';
import { isQuotable, isWholeSentence } from './page-sentences';
import type { PlannedChange, PlannedItem } from './planned-change';

const CHAPTER = 'Architecture change';
const KEYS = ['verdict', 'why', 'asks', 'new', 'edge', 'change', 'gone', 'decision'];
/** These stand there once. */
const SINGLE = ['verdict', 'why'];

/**
 * Reads a planned change out of a Markdown text (`specs/architecture-change.md`), which may hold other chapters. It
 * always answers: what cannot be read stands in `findings`, and nothing is passed over in silence.
 */
export function parseChange(text: string): PlannedChange {
  if (text.length > MOST_TEXT) {
    return { ...changeFrom([], []), findings: [findingOf('too_large', 1)] };
  }
  const page = readMarkdownPage(text.replace(/^\uFEFF/, ''));
  const chapters = page.headings.filter((heading) => heading.text.toLowerCase() === CHAPTER.toLowerCase());
  const [chapter] = chapters;
  if (chapter === undefined) {
    return { ...changeFrom([], []), findings: [findingOf('no_chapter', 1)] };
  }
  // The page texts stand in code blocks, so the next heading is one of the text around the chapter.
  const own = { from: chapter.at + 1, to: chapter.introEnd };
  const lines = page.lines.map(withoutEnd);
  const blocks = codeBlocks(page);
  const end = endMark(lines, own, blocks);
  const read = { from: own.from, to: end ?? own.to };
  const pages = { from: firstMark(page, read), to: read.to };
  const rows = entriesIn(lines, { from: own.from, to: pages.from }, blocks);
  const texts = new PageTexts(page).read(pages);
  const change = changeFrom(rows.entries, [...chapterFindings(page, chapters), ...rows.findings, ...strayMarks(page, read), ...texts.findings]);
  const whole = { ...change, title: titleAbove(page, chapter), pages: texts.steps };
  const last = endFindings(lines, end, own.to, change.verdict);
  return { ...whole, findings: [...whole.findings, ...last, ...verdictFindings(whole, chapter.at + 1)].sort((a, b) => a.line - b.line) };
}

/** Without the last line nobody knows whether something is missing; what follows it belongs to the text around. */
function endFindings(lines: readonly string[], end: number | null, to: number, verdict: PlannedChange['verdict']): readonly Finding[] {
  if (end === null) {
    return verdict === 'changes' ? [findingOf('no_end', to)] : [];
  }
  const after = lines.slice(end + 1, to).findIndex((line) => line.trim() !== '');
  return [
    ...(lines[end] === '<!-- end of pages -->' ? [] : [findingOf('loose_form', end + 1, { name: lines[end]?.trim() ?? '' })]),
    ...(after < 0 ? [] : [findingOf('after_end', end + after + 2, { name: lines[end + 1 + after]?.trim().slice(0, 120) ?? '' })]),
  ];
}

/** The first line of each code block, and the line after it. */
const codeBlocks = ({ tokens, bodyAt }: MarkdownPage): ReadonlyMap<number, number> =>
  new Map(tokens.flatMap(({ type, level, map }) => (type === 'fence' && level === 0 && map ? [[bodyAt + map[0], bodyAt + map[1]] as const] : [])));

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
        note('unreadable', entry, `${entry.key}: ${entry.value}`, FORMS[entry.key]);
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
    verdict: one('verdict', ['fits', 'changes']),
    why: of('why')[0]?.value ?? '',
    asks: each(of('asks'), askOf),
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
  change.asks.filter(({ says, sentence }) => says === 'missing' && !isWholeSentence(sentence)).forEach(({ sentence, line }) => findings.push(findingOf('no_sentence', line, { name: sentence })));
  change.asks.filter(({ says, sentence }) => says === 'false' && !isQuotable(sentence)).forEach(({ sentence, line }) => findings.push(findingOf('quotes_too_little', line, { name: sentence })));
  return { ...change, findings };
}

/** Whether verdict, reason and lines go together. */
function verdictFindings({ verdict, why, asks, findings, ...change }: PlannedChange, line: number): readonly Finding[] {
  const { newComponents, newMembers, edges, changed, gone, pages } = change;
  // A decision that is replaced or still to be written changes the architecture, also without a line about the code.
  const decided = change.decisions.filter(({ stance }) => stance !== 'fits');
  const items = [newComponents, newMembers, edges, changed, gone, pages, decided].some((list) => list.length > 0);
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
  if (verdict === 'fits' && asks.length > 0) {
    found.push('fits_and_asks');
  }
  if (verdict === 'changes' && asks.length === 0 && !findings.some(({ kind, names }) => kind === 'unreadable' && names.name?.startsWith('asks:') === true)) {
    found.push('changes_without_asks');
  }
  // A line that could not be read was meant to say something.
  if (verdict === 'changes' && !items && !findings.some(({ weight }) => weight === 'refused')) {
    found.push('changes_without_items');
  }
  return found.map((kind) => findingOf(kind, line));
}
