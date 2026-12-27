/**
 * The few words the voice puts in place of what cannot be read aloud. They follow the language of the answer, not the
 * language of the interface: they are heard inside its sentences and never stand on the screen.
 */
export type SpokenLanguage = 'de' | 'en';

export interface SpokenWords {
  readonly code: string;
  readonly mail: string;
  readonly id: string;
  readonly dot: string;
  readonly and: string;
  readonly times: string;
  link(site: string): string;
  table(columns: string, rows: number): string;
  /** What *Try it* says. */
  readonly sample: string;
  /** In a conversation by voice, when a card or a dialog waits. */
  readonly decide: string;
}

const GERMAN: SpokenWords = {
  code: 'Hier steht Code.',
  mail: 'eine Mailadresse',
  id: 'eine Kennung',
  dot: 'Punkt',
  and: 'und',
  times: 'mal',
  link: (site) => `Link zu ${site}`,
  table: (columns, rows) => `Eine Tabelle mit ${rows} ${rows === 1 ? 'Zeile' : 'Zeilen'}: ${columns}.`,
  sample: 'So klingen die Antworten. Jeder Satz wird gesprochen, sobald er fertig ist.',
  decide: 'Ich brauche deine Entscheidung auf dem Bildschirm.',
};

const ENGLISH: SpokenWords = {
  code: 'Here is some code.',
  mail: 'a mail address',
  id: 'an id',
  dot: 'dot',
  and: 'and',
  times: 'times',
  link: (site) => `link to ${site}`,
  table: (columns, rows) => `A table with ${rows} ${rows === 1 ? 'row' : 'rows'}: ${columns}.`,
  sample: 'This is how the answers sound. Each sentence is spoken as soon as it is finished.',
  decide: 'I need your decision on the screen.',
};

export const wordsIn = (language: SpokenLanguage): SpokenWords => (language === 'de' ? GERMAN : ENGLISH);

const GERMAN_MARKS = /[äöüß]|\b(?:der|die|das|und|ist|nicht|ein|eine|ich|du|mit|auf|für|von|zu|sind|wird|auch|es|im|den)\b/gi;
const ENGLISH_MARKS = /\b(?:the|and|is|not|a|an|i|you|with|on|for|of|to|are|will|also|it|in|this|that)\b/gi;

/** German or English, by the small words of the text; null where nothing tells. */
export function languageOf(text: string): SpokenLanguage | null {
  const count = (marks: RegExp): number => text.match(marks)?.length ?? 0;
  const lead = count(GERMAN_MARKS) - count(ENGLISH_MARKS);
  return lead === 0 ? null : lead > 0 ? 'de' : 'en';
}
