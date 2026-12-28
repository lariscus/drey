/**
 * Whether the owner said something in a conversation, and his whole statement. The model names what it wants to keep;
 * the code finds the sentence in his messages and answers HIS words, never the model's, so a passage that leaves out
 * his "never" still keeps the "never". Lower case, telegram style and typing errors count: the passage is compared
 * word by word, with room for a slip in each. What he quotes, asks, reports or takes back is no statement of his, and
 * goes on the card he presses. A sentence that holds a pasted passage is not his alone. Pure.
 */
import { OWNER_LINE_MAX } from '../stores/owner-line';
import { PASTED, flat, paragraphsOf } from './own-paragraphs';
import { sentencesOf } from './sentences';
import { alike, wordsIn } from './word-match';

export type SaidReply =
  | { readonly ok: true; readonly statement: string }
  /**
   * `unsaid`: none of his sentences holds it. `question`: he asked. `long`: his statement does not fit a line.
   * `unclear`: quoted, reported, only imagined, taken back, or nothing without what stood before.
   */
  | { readonly ok: false; readonly why: 'unsaid' | 'question' | 'long' | 'unclear' };

const setOf = (words: string): ReadonlySet<string> => new Set(words.split(' '));

/** What others say, and what he only imagines. */
const NOT_HIS = setOf(
  'said says say told tells thinks believes claims claimed suggests suggested supposedly apparently allegedly would might maybe perhaps probably ' +
    'sagt sagte sagten meint meinte behauptet behauptete schreibt schrieb glaubt laut angeblich würde würden würd wäre wären hätte hätten könnte könnten vielleicht wahrscheinlich eventuell',
);
/** A question without its mark opens so. */
const ASKS = setOf('should shall can could does did may who why how which soll sollen sollten sollte kann können könnten kannst darf dürfen wer warum wieso weshalb wie welche welcher welches');
/** The next sentence takes this one back. */
const TAKES_BACK = /^(?:ach )?(?:nee|nein|nö|nope|not any ?more|quatsch|scherz|spaß|vergiss|forget it|just kidding|no wait|only joking)(?![\p{L}])/iu;
const TAKEN_BACK_INSIDE = /(?:\.{2,}|\u2026|,|\.) *(?:ach )?(?:nee|quatsch|scherz|vergiss es|forget it|just kidding)(?![\p{L}])/iu;
const NOT_MEANT = /[;:]-?[)(DPp]|[\u{1F609}\u{1F643}\u{1F61C}\u{1F61D}]/u;

/** What may stand before the first word that counts. */
const FILLERS = setOf('ach also aber ja nein nee so und well ok okay and but bitte please hey hi hallo hello pia übrigens nochmal');
const POINTS_BACK = setOf('it this that these those he she they es dies diese dieser dieses er sie davon damit dafür dagegen dabei dazu danach');
const ARTICLES = setOf('das die der den dem');
/** After an article in a message without capitals, only these say that no noun follows: "das macht ralf". */
const SMALL = setOf(
  'ist sind war waren wird werden macht machen mach machst geht gehen will willst wollen hat habe hab haben kann können soll sollen muss müssen darf bleibt stimmt passt gilt reicht nehmen nimmt finde find mag so ich wir du er sie auch nicht immer nie',
);
/** Fewer words than this mean nothing after a question or an exclamation. */
const FRAGMENT = 4;
/** So much of the passage has to stand in his sentence. */
const HELD = 0.75;

/** Whether the sentence opens with a word for something said before: "das macht Ralf", "It never works". */
function pointsBack(statement: string): boolean {
  const words = statement.match(/[\p{L}\p{N}']+/gu) ?? [];
  const at = words.findIndex((word) => !FILLERS.has(word.toLowerCase()));
  const first = words[at]?.toLowerCase() ?? '';
  const next = words[at + 1] ?? '';
  const capitals = /\p{Lu}/u.test(statement.slice(1));
  const lone = capitals ? SMALL.has(next) || next === '' : SMALL.has(next.toLowerCase()) || next === '';
  return POINTS_BACK.has(first) || (ARTICLES.has(first) && lone);
}

/** `statement` with the sentences it leans on, `i` its place; null when what it leans on is not in the paragraph. */
function whole(sentences: readonly string[], i: number): string | null {
  let from = i;
  while (pointsBack(sentences[from]!) || (from > 0 && /[!:,;]$/.test(sentences[from - 1]!) && wordsIn(sentences[from - 1]!).length < FRAGMENT)) {
    if (from === 0) {
      return null;
    }
    from -= 1;
  }
  return sentences.slice(from, i + 1).join(' ');
}

/** Whether the sentence is somebody else's, only imagined, or taken back in the next breath. */
function notMeant(sentence: string, after: string, small: readonly string[]): boolean {
  return TAKES_BACK.test(after) || TAKEN_BACK_INSIDE.test(sentence) || NOT_MEANT.test(`${sentence} ${after}`) || small.some((word) => NOT_HIS.has(word));
}

const asks = (sentence: string, small: readonly string[]): boolean => sentence.includes('?') || ASKS.has(small[0] ?? '');

function judged(sentences: readonly string[], i: number, next: string, max: number): SaidReply {
  const sentence = sentences[i]!;
  const small = (sentence.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? []).filter((word) => !FILLERS.has(word));
  if (asks(sentence, small)) {
    return { ok: false, why: 'question' };
  }
  const answersHimself = small.length < FRAGMENT && sentences[i - 1]?.includes('?') === true;
  const statement = answersHimself ? null : whole(sentences, i);
  if (statement === null || statement.includes(PASTED) || statement.includes('?') || notMeant(sentence, sentences[i + 1] ?? next, small)) {
    return { ok: false, why: 'unclear' };
  }
  return statement.length > max ? { ok: false, why: 'long' } : { ok: true, statement };
}

/** How much of `wanted` stands in `sentence`, 0 to 1; a word with a slip counts. */
function heldIn(wanted: readonly string[], sentence: string): number {
  const words = wordsIn(sentence);
  return wanted.filter((word) => words.some((one) => alike(one, word))).length / wanted.length;
}

/** The place among `sentences` that holds the passage best; a passage over several sentences counts as its last one with all before it. */
function placeOf(sentences: readonly string[], wanted: readonly string[]): { readonly joined: readonly string[]; readonly at: number; readonly held: number } {
  const single = sentences.map((sentence) => heldIn(wanted, sentence));
  const best = Math.max(...single);
  if (best >= HELD) {
    return { joined: sentences, at: single.lastIndexOf(best), held: best };
  }
  const touched = single.flatMap((held, i) => (held > 0 ? [i] : []));
  const [from, to] = [touched[0] ?? 0, touched.at(-1) ?? 0];
  const joined = [...sentences.slice(0, from), sentences.slice(from, to + 1).join(' '), ...sentences.slice(to + 1)];
  return { joined, at: from, held: heldIn(wanted, joined[from] ?? '') };
}

/** `messages`: what he typed, oldest first, each pasted passage as {@link PASTED}; the newest that holds the passage counts. `max`: what the place it goes to takes. */
export function saidByOwner(messages: readonly string[], passage: string, max: number = OWNER_LINE_MAX): SaidReply {
  const wanted = wordsIn(flat(passage));
  if (wanted.length === 0) {
    return { ok: false, why: 'unsaid' };
  }
  for (const message of [...messages].reverse()) {
    const paragraphs = paragraphsOf(message);
    const places = paragraphs.map(({ text }) => placeOf(sentencesOf(text), wanted));
    const best = Math.max(0, ...places.map(({ held }) => held));
    if (best >= HELD) {
      const found = places.flatMap(({ joined, at, held }, i): SaidReply[] =>
        held < best ? [] : [paragraphs[i]!.his ? judged(joined, at, paragraphs[i + 1]?.text ?? '', max) : { ok: false, why: 'unclear' }],
      );
      // The same words quoted and said: the quotation decides, for nobody can tell which was meant.
      return found.find((reply) => !reply.ok) ?? found.at(-1)!;
    }
  }
  return { ok: false, why: 'unsaid' };
}
