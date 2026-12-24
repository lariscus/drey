import { CHAPTER } from './parse-change';
import { END } from './parse-pages';
import { nameOf, readMarkdownPage } from './markdown-page';
import type { PageStep, PlannedChange, PlannedItem } from './planned-change';

const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim();
const said = (head: string, text: string): string => (text === '' ? head : `${head}: ${oneLine(text)}`);
const itemRow = (key: string, { target, file, text }: PlannedItem): string => said(`${key}: ${target}${file === '' ? '' : ` in ${file}`}`, text);

/** The chapter as text, in the order a reader wants it. `parseChange` reads the same change out of it again. */
export function writeChange(change: Omit<PlannedChange, 'findings'>): string {
  const { title, status, verdict, why, newComponents, newMembers, edges, changed, gone, decisions, pages } = change;
  const rows = [
    ...(status === 'planned' ? [] : [`status: ${status}`]),
    ...(verdict === null ? [] : [`verdict: ${verdict}`]),
    `why: ${oneLine(why)}`,
    ...newComponents.map(({ name, folder, decides, doesNotDecide }) =>
      [`new: ${name} in ${folder}`, ...(decides === '' ? [] : [`decides: ${oneLine(decides)}`]), ...(doesNotDecide === '' ? [] : [`not: ${oneLine(doesNotDecide)}`])].join('; ')),
    ...newMembers.map((item) => itemRow('new', item)),
    ...edges.map(({ from, to, member }) => said(`edge: ${from} -> ${to}`, member)),
    ...changed.map((item) => itemRow('change', item)),
    ...gone.map((item) => itemRow('gone', item)),
    ...decisions.map(({ id, stance, text }) => said(`decision: ${stance === 'new' ? 'new' : `${id} ${stance}`}`, text)),
  ];
  return [
    ...(title === '' ? [] : [`# ${title}`, '']),
    `### ${CHAPTER}`,
    '',
    ...rows.map((row) => `- ${row}`),
    ...pages.flatMap((step) => ['', markOf(step), ...(step.text === '' ? [] : ['', step.text])]),
    ...(pages.length === 0 ? [] : ['', END]),
    '',
  ].join('\n');
}

function markOf({ page, place, heading, text }: PageStep): string {
  if (place === 'new_page' || place === 'gone_page') {
    return `<!-- page: ${page}; ${place === 'new_page' ? 'new' : 'gone'} -->`;
  }
  if (place !== 'section') {
    return `<!-- page: ${page}; ${place}: ${heading} -->`;
  }
  const first = readMarkdownPage(text).headings[0];
  return first !== undefined && nameOf(first) === heading ? `<!-- page: ${page} -->` : `<!-- page: ${page}; was: ${heading} -->`;
}
