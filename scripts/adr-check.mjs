/**
 * The findings over all architecture decision records of a tree (`adrs.mjs check`) and over what a range did to
 * the decided ones (`adrs.mjs changed`, `land-block.mjs gate`).
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { ADR_FILE, ADRS, closedText, differenceOf, formFindings, INDEX, isRecord, linkTargets, numberOf, statusOf, supersededByOf, supersedesOf, titleOf } from './adr-core.mjs';

/** How many lines a record in an older form may gain: a corrected sentence, no added section. */
const OLD_FORM_SLACK = 2;

/** An older form says its status as a word below the heading or after "Status:". */
const OLD_PROPOSED = /(^## Status\s+|^[-*\s]*Status:\s*)\**Proposed/im;

/** How a decided record may end; every other change of its status is a new decision. */
const ENDS = ['Superseded', 'Deprecated'];

function recordsOf(root) {
  const dir = path.join(root, ADRS);
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((file) => ADR_FILE.test(file)).sort().map((file) => {
    const text = readFileSync(path.join(dir, file), 'utf8').replace(/\r\n/g, '\n');
    return { file, number: numberOf(file), text, inForm: isRecord(text) };
  });
}

/** The index rows as `{ number, target, title, status }`. */
function indexRows(root) {
  const file = path.join(root, INDEX);
  const text = existsSync(file) ? readFileSync(file, 'utf8') : '';
  return text.split(/\r?\n/).flatMap((line) => {
    const row = /^\|\s*\[(\d{4})\]\(([^)]+)\)\s*\|\s*(.*?)\s*\|\s*(.*?)\s*\|\s*$/.exec(line);
    return row ? [{ number: row[1], target: path.posix.basename(row[2]), title: row[3], status: row[4] }] : [];
  });
}

function indexFindings(records, rows) {
  const found = [];
  const say = (text) => found.push({ page: INDEX, text });
  for (const { file, number, text, inForm } of records) {
    const own = rows.filter((row) => row.target === file);
    if (own.length !== 1) say(`${file} has ${own.length} rows, not one`);
    if (own.length !== 1 || !inForm) continue;
    if (own[0].title !== titleOf(text)) say(`the title of ${number} is not the one of the record`);
    if (!own[0].status.startsWith(statusOf(text))) say(`the status of ${number} is not the one of the record (${statusOf(text)})`);
  }
  for (const row of rows) if (!records.some((r) => r.file === row.target)) say(`${row.number} has no record ${row.target}`);
  return found;
}

/** A replacement stands in both records; one in an older form is not asked for its side. */
function pairFindings(record, byNumber) {
  const missing = (numbers, sideOf, words) => numbers
    .filter((n) => byNumber.get(n)?.inForm && !sideOf(byNumber.get(n).text).includes(record.number))
    .map((n) => `it ${words} ADR-${n}, and that record does not say so`);
  // A proposal, or one that was turned down, has ended nothing yet.
  const replaces = ['Proposed', 'Rejected'].includes(statusOf(record.text)) ? [] : supersedesOf(record.text);
  return [...missing(replaces, supersededByOf, 'supersedes'), ...missing(supersededByOf(record.text), supersedesOf, 'is superseded by')];
}

/** `{ page, text }` for everything wrong with the records of a tree. */
export function checkRecords(root) {
  const records = recordsOf(root);
  const byNumber = new Map(records.map((r) => [r.number, r]));
  const found = records.filter((r) => r.inForm).flatMap((record) => {
    const broken = linkTargets(record.text).filter((to) => !existsSync(path.join(root, ADRS, to))).map((to) => `broken link ${to}`);
    return [...formFindings(record.file, record.text), ...pairFindings(record, byNumber), ...broken].map((text) => ({ page: `${ADRS}/${record.file}`, text }));
  });
  const twice = records.filter((r) => byNumber.get(r.number) !== r).map((r) => ({ page: `${ADRS}/${r.file}`, text: `the number ${r.number} is taken twice` }));
  return [...found, ...twice, ...indexFindings(records, indexRows(root))];
}

function git(root, args) {
  const run = spawnSync('git', ['-c', 'core.quotePath=false', ...args], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (run.status !== 0) throw new Error(`git ${args[0]} failed: ${run.stderr.trim()}`);
  return run.stdout;
}

const textAt = (root, commit, file) => git(root, ['show', `${commit}:${file}`]).replace(/\r\n/g, '\n');

/** What one record's change means, or null when it is one a decided record may have. */
export function changeOf(before, after) {
  if (!isRecord(before)) {
    if (after === null) return OLD_PROPOSED.test(before) ? null : 'a record was removed';
    if (isRecord(after)) return null;
    const grown = after.split('\n').length - before.split('\n').length;
    return grown > OLD_FORM_SLACK ? `an older record grew by ${grown} lines: a later change is a new record` : null;
  }
  if (statusOf(before) === 'Proposed') return null;
  if (after === null) return `a decided record (${statusOf(before)}) was removed`;
  const ending = statusOf(before) === 'Accepted';
  if (statusOf(after) !== statusOf(before) && !(ending && ENDS.includes(statusOf(after)))) return `the status went from ${statusOf(before)} to ${statusOf(after)}`;
  const [was, is] = [closedText(before, ending), closedText(after, ending)];
  return was === is ? null : `a decided record was changed: ${differenceOf(was, is)}`;
}

/** A new record is written in the form of the skill and takes a number no record ever had. */
function newRecordFindings(file, text, used) {
  const found = isRecord(text) ? [] : ['a new record without the header table of the skill architecture-decision-record'];
  const number = numberOf(path.posix.basename(file));
  if (used.has(number)) found.push(`the number ${number} belonged to another record: a number is never used again`);
  return found.map((words) => ({ page: file, text: words }));
}

/**
 * The records HEAD changed since it left `base`: `errors` that have to be put right, and `touched`, changes a decided
 * record normally does not have, each to be undone or explained.
 */
export function closedSince(root, base) {
  const from = git(root, ['merge-base', base, 'HEAD']).trim();
  const list = (args) => git(root, args).split('\n').filter((f) => ADR_FILE.test(path.posix.basename(f)));
  const old = list(['ls-tree', '-r', '--name-only', from, '--', `${ADRS}/`]);
  const now = new Set(list(['ls-tree', '-r', '--name-only', 'HEAD', '--', `${ADRS}/`]));
  const used = new Set(list(['log', '--diff-filter=A', '--no-renames', '--name-only', '--format=', from, '--', `${ADRS}/`]).map((f) => numberOf(path.posix.basename(f))));
  const errors = [];
  const touched = [];
  for (const file of list(['diff', '--name-only', '--no-renames', from, 'HEAD', '--', `${ADRS}/`])) {
    const after = now.has(file) ? textAt(root, 'HEAD', file) : null;
    if (!old.includes(file)) errors.push(...newRecordFindings(file, after, used));
    else {
      const text = changeOf(textAt(root, from, file), after);
      if (text) touched.push({ page: file, text });
    }
  }
  return { errors, touched };
}
