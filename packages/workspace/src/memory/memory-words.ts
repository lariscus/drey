/** Which words of a sentence say what it is about. Folded, as they are compared. Pure. */
import { wordsIn } from './own-words/word-match';

const setOf = (words: string): ReadonlySet<string> => new Set(words.split(' '));

/** Words that stand in every sentence: they tell no item from another. */
const COMMON = setOf(
  'a an and are as at be been by can do does for from has have how i if in is it its my not of on or our so that the then there this to us was we what when where which why will with you your ' +
    'aber ach alle als also am an auch auf aus bei beim bin bis bitte da damit das dass dem den der des die doch ein eine einem einen einer es fur haben hab hat ich ihr im in ist ja kann kannst kein keine keinen man mir mit nach ne nee nein nicht noch nun nur oder schon sich sie sind so uber um und uns unser unsere von vor warum was wenn wer wie wieder wir wird wo zu zum zur ' +
    'vergessen vergiss forget remember merk merke',
);
/** A sentence with one of these puts something older right. */
export const CORRECTS = setOf('jetzt now nun mehr anymore longer statt stattdessen instead doch neu neue neuer new geandert changed verschoben moved falsch wrong korrektur correction nimmer rather lieber');

export const telling = (text: string): readonly string[] => [...new Set(wordsIn(text))].filter((word) => !COMMON.has(word));
