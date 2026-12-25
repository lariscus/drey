/**
 * What does not fit in a planned change. How much it weighs:
 * - `refused`: the text cannot be taken for what it says; nothing is woven and nothing should be confirmed;
 * - `contradicts`: code, decisions or pages say otherwise;
 * - `not_found`: looked up and not found among what was read, which is not all there is;
 * - `noted`: worth knowing; the meaning is clear.
 */
export type FindingWeight = 'refused' | 'contradicts' | 'not_found' | 'noted';

export interface Finding {
  readonly kind: FindingKind;
  readonly weight: FindingWeight;
  /** The line of the change it is about, from 1. */
  readonly line: number;
  readonly names: FindingNames;
}

/** The names a sentence is made with. */
export interface FindingNames {
  readonly name?: string;
  readonly other?: string;
}

interface Rule {
  readonly weight: FindingWeight;
  readonly says: (name: string, other: string) => string;
}

const refused = (says: Rule['says']): Rule => ({ weight: 'refused', says });
const contradicts = (says: Rule['says']): Rule => ({ weight: 'contradicts', says });
const notFound = (says: Rule['says']): Rule => ({ weight: 'not_found', says });
const noted = (says: Rule['says']): Rule => ({ weight: 'noted', says });

const RULES = {
  too_large: refused(() => 'The text is too long to be a planned change.'),
  no_chapter: refused(() => 'There is no chapter "### Architecture change".'),
  two_chapters: refused(() => 'The chapter "### Architecture change" stands there twice.'),
  inner_heading: refused((name) => `The chapter has no headings of its own: ${name}. Take the heading out and leave its lines in the list, or write "<!-- end of pages -->" above it if it belongs to the text around`),
  no_verdict: refused(() => 'The line "- verdict: fits" or "- verdict: changes" is missing.'),
  no_why: refused(() => 'The line "- why: ..." is missing.'),
  unknown_key: refused((name) => `The key "${name}" is not known.`),
  unknown_value: refused((name, other) => `"${other}" is no value of "${name}".`),
  said_twice: refused((name) => `The key "${name}" stands there twice.`),
  unreadable: refused((name, other) => `This line cannot be read: ${name}. It has to look like this: ${other}`),
  fits_with_items: refused(() => 'The verdict is "fits", but the chapter says that something changes.'),
  changes_without_items: refused(() => 'The verdict is "changes", but the chapter does not say what.'),
  fits_and_asks: refused(() => 'The verdict is "fits", but a line "- asks: ..." says that the owner has to be asked.'),
  changes_without_asks: refused(() => 'The verdict is "changes", but no line "- asks: ..." says which sentence about the architecture becomes false or is missing.'),
  no_sentence: refused((name) => `This has to be one whole sentence with at least five words and a point at its end: ${name}`),
  quotes_too_little: refused((name) => `This has to be a whole sentence of the page, with at least three words: ${name}`),
  unreadable_page: refused((name) => `This page line cannot be read: ${name}. It has to look like this: <!-- page: docs/architecture/a.md -->, before the --> perhaps "; new", "; gone", or "; was: ", "; intro: ", "; after: ", "; before: ", "; gone: " and a heading with its # signs`),
  no_end: refused(() => 'The last line "<!-- end of pages -->" is missing: the text may have been cut off.'),
  stray_page: refused((name) => `This page line does not stand in the chapter: ${name}`),
  text_outside: refused((name) => `This stands outside of the code blocks with the page texts: ${name}. Each page line is followed by one code block "markdown", and its fence is longer than every fence in the text`),
  open_text: refused((name) => `The code block with the text for ${name} is not closed.`),
  short_fence: refused((name) => `The fence around the text for ${name} has to be longer than every fence in the text.`),
  no_text: refused((name) => `The text for ${name} is missing.`),
  text_of_gone: refused((name) => `${name} goes, but a text stands below it.`),
  no_heading: refused((name) => `The text for ${name} has to begin with its heading.`),
  two_sections: refused((name, other) => `The text for ${name} holds a second section: ${other}`),
  open_fence: refused((name) => `A code block in the text for ${name} is not closed.`),

  loose_form: noted((name) => `Read, but not in the usual form: ${name}`),
  unread_text: noted((name) => `This text belongs to no key and is left out: ${name}`),
  after_end: noted((name) => `This stands after the last line of the chapter and is not read: ${name}`),
  hidden_signs: noted((name, other) => `The text for ${name} holds signs that cannot be seen: ${other}`),
  says_nothing: noted((name) => `The line about ${name} does not say what becomes different.`),

  no_component: notFound((name) => `${name} was not found among the exported names.`),
  no_member: notFound((name, other) => `${name} was not found among the public members of ${other}.`),
  member_hidden: noted((name, other) => `${name} is private in ${other}: no other component can call it.`),
  hidden_used: contradicts((name, other) => `${name} is private in ${other}, and no line says that this changes.`),
  not_checked: noted((name) => `${name} was not checked: the facts of the code hold no channels and no commands.`),
  not_all_read: noted((name, other) => `${name} could not be checked in full, as some of the code was not read: ${other}`),
  edge_known: noted((name, other) => `The file of ${name} has to do with ${other} already. Whether ${name} uses it in this way was not checked.`),
  goes_too: contradicts((name) => `${name} is said to go, but this line still counts on it.`),
  name_twice: noted((name, other) => `${name} is exported by several files, and all of them are meant here: ${other}. "${name} in <file>" means one.`),
  end_twice: noted((name, other) => `${name} is exported by several files, and this line does not say which it means: ${other}`),
  member_open: noted((name, other) => `${name} is not among the members of ${other} that were read. That line of the plan can bring it, so it was not checked.`),
  name_elsewhere: noted((name, other) => `Another ${name} is exported already: ${other}`),
  already_there: contradicts((name, other) => `${name} is said to be new, but it is there already: ${other}`),
  folder_new: noted((name) => `No file with an exported name was found in ${name}.`),
  edge_exists: contradicts((name, other) => `${name} uses ${other} already.`),
  gone_in_use: contradicts((name, other) => `${name} goes, but these files use it, and no line says what becomes of them: ${other}. A line such as "- change: <Name> in <file>: ..." settles each`),
  no_decision: contradicts((name) => `There is no decision ${name}.`),
  decision_ended: contradicts((name, other) => `${name} does not hold any more. Its status is "${other}".`),
  decision_not_accepted: noted((name, other) => `The status of ${name} is "${other}".`),
  text_names_unknown: noted((name) => `These names of the new text were not found in the code, and the page does not have them today: ${name}`),
  text_names_gone: noted((name) => `The new text still names ${name}, which goes.`),
  text_without_new: noted((name) => `No page text names the new component ${name}.`),

  sentence_not_there: contradicts((name, other) => `${other} does not say this as a whole sentence, word for word: ${name}`),
  sentence_there: contradicts((name, other) => `This is said to be missing, but ${other} says it already: ${name}`),
  sentence_not_looked_up: noted((name, other) => `Whether a page says this already was not checked${other === '' ? '' : `, as these could not be read: ${other}`}: ${name}`),

  page_unread: contradicts((name, other) => `${name} could not be read: ${other}`),
  page_too_large: contradicts((name) => `${name} is too long to be worked on.`),
  no_page: contradicts((name) => `There is no page ${name}.`),
  page_there: contradicts((name) => `${name} is said to be new, but it is there already.`),
  page_changed: contradicts((name) => `${name} does not read any more as it did at confirmation.`),
  page_twice: refused((name) => `${name} comes or goes as a whole, and another line changes a part of it.`),
  page_spelled: contradicts((name, other) => `${name} and ${other} are one file on some disks. Write the path in one way.`),
  no_section: contradicts((name, other) => `${other} has no section "${name}".`),
  section_twice: contradicts((name, other) => `${other} has the section "${name}" more than once. Name the heading above it as well.`),
  section_changed: contradicts((name, other) => `The section "${name}" of ${other} does not read any more as it did at confirmation.`),
  overlap: refused((name, other) => `Two lines change the same place of ${other}: "${name}" lies in another section that changes.`),
  drops_heading: contradicts((name, other) => `The new text of ${other} leaves out "${name}". Write it, or say with a line of its own that it goes.`),
  gone_still_there: contradicts((name, other) => `"${name}" of ${other} is said to go, but the new text still has it.`),
  splits_section: contradicts((name, other) => `With "${name}" at this place and level, ${other} would put sections that stay below another heading.`),
  section_there: contradicts((name, other) => `${other} would have the section "${name}" twice.`),
  breaks_page: contradicts((name, other) => `With the new texts of ${other}, this place would be read differently, although nothing says that it changes: "${name}". An element that is not closed can be the reason, or a link definition such as "[name]: address" that comes or goes.`),
} satisfies Readonly<Record<string, Rule>>;

export type FindingKind = keyof typeof RULES;

export const findingOf = (kind: FindingKind, line: number, names: FindingNames = {}): Finding => ({ kind, weight: RULES[kind].weight, line, names });

/** The sentence of a finding, for an agent, a log and a screen without words of its own. */
export const sentenceOf = ({ kind, names: { name = '', other = '' } }: Finding): string => RULES[kind].says(name, other);

export const isRefused = (findings: readonly Finding[]): boolean => findings.some(({ weight }) => weight === 'refused');
