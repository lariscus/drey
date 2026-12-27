/** Text of a page or a model as a person sees it: nothing invisible in it, and no letter that only looks like another. */

const UNSEEN = /[\p{C}\p{Default_Ignorable_Code_Point}\u2800]/gu;
/** Spaces that look like the plain one, or like none. */
const ODD_SPACE = /[^\S \n]|[\u2028\u2029]/u;

/** One line, without what nobody can see. */
export const visible = (text: string): string => text.replace(/\s+/g, ' ').replace(UNSEEN, '').replace(/ {2,}/g, ' ').trim();

/** The same with its lines and spaces as they are. */
export const seenLines = (text: string): string => text.split(/\r\n?|\n/).map((line) => line.replace(UNSEEN, '')).join('\n');

/** Whether a person sees every character of it; `lines`: a line may end in it. */
export const isAllSeen = (text: string, lines: boolean): boolean => {
  const line = lines ? text.replaceAll('\n', '') : text;
  return line.replace(UNSEEN, '') === line && !ODD_SPACE.test(line);
};

const LOOKS_LIKE: ReadonlyMap<string, string> = new Map(
  ['аa', 'вb', 'еe', 'ёe', 'кk', 'мm', 'нh', 'оo', 'рp', 'сc', 'тt', 'уy', 'хx', 'іi', 'їi', 'јj', 'ѕs', 'ԁd', 'ԛq', 'ԝw', 'һh', 'ӏl', 'αa', 'βb', 'εe', 'ηn', 'ιi', 'κk', 'νv', 'οo', 'ρp', 'τt', 'υu', 'χx', 'ıi', 'ɑa', 'ɡg'].map((pair) => {
    const [from, to] = [...pair];
    return [from!, to!];
  }),
);

/** For comparing with known words: small letters, and look-alikes as the letters they stand for. */
export const plainWords = (text: string): string => [...visible(text.normalize('NFKC')).toLowerCase()].map((letter) => LOOKS_LIKE.get(letter) ?? letter).join('');
