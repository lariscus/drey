/**
 * What an architecture decision record looks like (skill `architecture-decision-record`): reading one, and the
 * findings of its form. Pure: text in, findings out.
 */
import { linksOf, proseLines } from './arch-docs-core.mjs';

export const ADRS = 'docs/09_architecture_decisions';
export const INDEX = `${ADRS}.md`;
export const ADR_FILE = /^(\d{4})-[^/]+\.md$/;

const ROWS = ['Status', 'Date', 'Decided by', 'Supersedes', 'Superseded by'];
const SECTIONS = ['Context', 'Decision drivers', 'Options considered', 'Decision', 'Consequences'];
const STATUS = /^(Proposed|Accepted|Rejected|Superseded|Deprecated, \d{4}-\d{2}-\d{2}: \S.*)$/;
const HEADER_ROW = /^\|\s*\*\*([^*|]+)\*\*\s*\|\s*(.*?)\s*\|\s*$/;
const LINK = /\[([^\]]*)\]\(<?([^()<>\s]*)>?(?:\s+"[^"]*")?\)/g;
/** The one row of a record whose options were hardly recorded (section 8 of the skill): it has no scores to add up. */
const UNSCORED = /^Why chosen, or why not$/i;

export const numberOf = (file) => ADR_FILE.exec(file)?.[1] ?? null;

/** The header table's rows as `[name, value]`, in order; [] for a record in an older form. */
export function headerOf(text) {
  const lines = proseLines(text);
  const start = lines.findIndex((l) => l.startsWith('|'));
  const section = lines.findIndex((l) => l.startsWith('## '));
  if (start < 0 || (section >= 0 && start > section)) return [];
  const rows = [];
  for (const line of lines.slice(start)) {
    if (!line.startsWith('|')) break;
    const row = HEADER_ROW.exec(line);
    if (row) rows.push([row[1], row[2]]);
  }
  return rows;
}

export const isRecord = (text) => headerOf(text).some(([name]) => name === 'Status');
const valueOf = (text, name) => headerOf(text).find(([row]) => row === name)?.[1] ?? '';
export const statusOf = (text) => valueOf(text, 'Status').split(',')[0];
export const titleOf = (text) => /^# \d{4}\. (.+?)\s*$/m.exec(text)?.[1] ?? null;
export const numbersIn = (value) => [...value.matchAll(/ADR-(\d{4})/g)].map((m) => m[1]);
export const supersedesOf = (text) => numbersIn(valueOf(text, 'Supersedes'));
export const supersededByOf = (text) => numbersIn(valueOf(text, 'Superseded by'));

function headerFindings(text, number) {
  const found = [];
  const header = headerOf(text);
  const status = valueOf(text, 'Status');
  if (!new RegExp(`^# ${number}\\. \\S`).test(text)) found.push(`the first line is not "# ${number}. <what was decided>"`);
  if (header.map(([name]) => name).join() !== ROWS.join()) found.push(`the header needs exactly the rows ${ROWS.join(', ')}, in this order`);
  if (!STATUS.test(status)) found.push(`the status "${status}" is none of Proposed, Accepted, Rejected, Superseded, "Deprecated, <date>: <reason>"`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(valueOf(text, 'Date'))) found.push('the date is not YYYY-MM-DD');
  if (!valueOf(text, 'Decided by')) found.push('"Decided by" is empty');
  for (const name of ['Supersedes', 'Superseded by']) {
    const value = valueOf(text, name);
    if (value !== 'none' && !numbersIn(value).length) found.push(`"${name}" is neither "none" nor a link to an ADR`);
  }
  if ((status === 'Superseded') !== supersededByOf(text).length > 0) found.push('the status Superseded and a link under "Superseded by" belong together');
  return found;
}

const MENTION = /ADRs?[- ](\d{4})/g;

/** Every mention of another record that is not a link to the file of that number. */
function mentionFindings(text, number) {
  const rest = proseLines(text).join('\n').replace(/`[^`\n]*`/g, '``').replace(LINK, (_, words, target) => {
    const linked = numberOf(target.split('#')[0].split('/').at(-1));
    return words.replace(MENTION, (name, to) => (to === linked ? '' : name));
  });
  return [...rest.matchAll(MENTION)].filter(([, to]) => to !== number).map(([name]) => `${name} is named without a link to its record`);
}

/** A record with several questions has a table for each. */
function tableFindings(text) {
  const lines = proseLines(text);
  return lines.flatMap((line, at) => (/^\|\s*Driver \\ Option\s*\|/.test(line) ? oneTable(lines.slice(at + 2)) : []));
}

/** The rows below the head of a decision table (`Driver \ Option`): the best score of each row is marked, and the last row is the right total. */
function oneTable(lines) {
  const rows = [];
  for (const line of lines) {
    if (!line.startsWith('|')) break;
    rows.push(line.split(/(?<!\\)\|/).slice(1, -1).map((c) => c.trim()));
  }
  if (rows.length === 1 && UNSCORED.test(rows[0][0].replaceAll('*', ''))) return [];
  const scores = (row) => row.slice(1).filter((_, i) => i % 2 === 0).map((cell) => ({ marked: cell.includes('★'), value: Number(/\d+/.exec(cell)?.[0] ?? NaN) }));
  const found = [];
  for (const row of rows) {
    const cells = scores(row);
    const best = Math.max(...cells.map((c) => c.value).filter((v) => !Number.isNaN(v)));
    if (cells.some((c) => c.marked !== (c.value === best))) found.push(`the row ${row[0]} does not mark exactly its best scores with ★`);
  }
  const total = rows.at(-1);
  if (total?.[0] !== '**Total**') return [...found, 'the decision table does not end with the row **Total**'];
  const sums = rows.slice(0, -1).map(scores).reduce((sum, row) => sum.map((s, i) => s + (row[i]?.value || 0)), scores(total).map(() => 0));
  if (scores(total).some((c, i) => c.value !== sums[i])) found.push(`the total is ${sums.join(', ')}, the table says otherwise`);
  return found;
}

/** What is wrong with the form of one record, given its file name. */
export function formFindings(file, text) {
  const number = numberOf(file);
  const sections = proseLines(text).filter((l) => l.startsWith('## ')).map((l) => l.slice(3).trim());
  return [
    ...headerFindings(text, number),
    ...(sections.join() === SECTIONS.join() ? [] : [`the sections are not ${SECTIONS.join(', ')}, in this order`]),
    ...mentionFindings(text, number),
    ...tableFindings(text),
  ];
}

export const linkTargets = (text) => linksOf(text).map((l) => l.path).filter(Boolean);

/**
 * A record without what may change once it is decided: the wrapping, where a link inside the project leads, and with
 * `ending` (an accepted record that ends) the status and "Superseded by".
 */
export function closedText(text, ending) {
  const rows = ending ? text.replace(/^\|\s*\*\*(Status|Superseded by)\*\*\s*\|.*$/gm, '') : text;
  return rows.replace(LINK, (link, words, target) => (/^[a-z][a-z0-9+.-]*:/i.test(target) ? link : words)).replace(/\s+/g, ' ').trim();
}

/** The words that differ between two closed texts, shortened: `"old" became "new"`. */
export function differenceOf(before, after) {
  const [a, b] = [before.split(' '), after.split(' ')];
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let end = 0;
  while (end < a.length - start && end < b.length - start && a.at(-1 - end) === b.at(-1 - end)) end++;
  const part = (words) => {
    const text = words.slice(start, words.length - end).join(' ');
    return text.length > 80 ? `${text.slice(0, 77)}...` : text;
  };
  return `"${part(a)}" became "${part(b)}"`;
}
