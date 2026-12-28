/** Whether the owner's own words name the one line that is to go. Pure. */
import { PASTED } from './own-words/own-paragraphs';
import { wordsIn } from './own-words/word-match';
import { telling } from './memory-words';
import { clausesOf, sameWord } from './same-value';

interface Line {
  readonly id: string;
  readonly title: string;
  readonly text: string;
}

/** He asks for something to go. */
const LETS_GO = /(?<!\p{L})(?:vergiss|vergessen|vergesse|lösch\p{L}*|streich\p{L}*|entfern\p{L}*|weg damit|nicht mehr|nimmer|forget|delete|remove|drop|no longer|any ?more)(?!\p{L})/iu;
/** He asks for the opposite, or only whether. */
const NOT_SO = /(?<!\p{L})(?:vergiss (?:das )?nicht|nicht (?:vergessen|löschen)|(?:don['’]?t|do not|never) (?:forget|delete|remove|drop))(?!\p{L})|^\s*(?:soll|sollen|sollte|should|shall)(?!\p{L})/iu;
/** Words for a line of the memory, and for its going. */
const FOR_A_LINE = new Set(
  'notiz notizen zeile zeilen eintrag eintrage regel regeln punkt info sache alte alten altes alter note notes line lines entry entries rule rules old thing about losch losche loschen streich streiche streichen entfern entferne entfernen weg mehr nimmer delete remove drop longer anymore stimmt gilt gelten passt holds true komplett ganz einfach mal jetzt now regarding wegen'.split(' '),
);

const names = (clause: string): readonly string[] => telling(clause).filter((word) => !FOR_A_LINE.has(word));

/**
 * True when the part of `message` that asks for something to go names `id` and no other line: every telling word of it
 * stands there. Where it says only "forget that", the part before says what.
 */
export function namedByOwner(message: string, lines: readonly Line[], id: string): boolean {
  if (NOT_SO.test(message)) {
    return false;
  }
  const clauses = message.split(/(?<=[?])/).filter((part) => !part.includes('?')).flatMap(clausesOf).filter((clause) => !clause.includes(PASTED));
  const asking = clauses.flatMap((clause, at) => (LETS_GO.test(clause) ? [at] : []));
  const said = asking.filter((at) => names(clauses[at]!).length > 0);
  const before = clauses.slice(0, asking.at(-1) ?? 0).filter((clause) => names(clause).length > 0).at(-1);
  const meant = said.length > 0 ? said.map((at) => names(clauses[at]!)) : before === undefined ? [] : [names(before)];
  const named = lines.filter((line) => meant.some((words) => words.every((word) => wordsIn(`${line.title} ${line.text}`).some((one) => sameWord(one, word)))));
  return named.length === 1 && named[0]!.id === id;
}
