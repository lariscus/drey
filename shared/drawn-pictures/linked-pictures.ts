import { frontmatterEnd } from '../frontmatter-end';
import { recordsForeign } from '../foreign-record';
import { Effort, htmlPictures, TooMuch } from './html-pictures';
import { imageMarks } from './image-marks';
import { loadsOf, type NoteLoads } from './loads';

/** `after` without what a note must not load; `refused`: it cannot be had without, and why, for the model. */
export type LinkedPictures = { readonly text: string } | { readonly refused: string };

const LOADS = 'a Mermaid diagram in it would load something from the web (a node with img, a picture tag, or a style with an address), and the note would ask that site whenever it is opened.';
const DIAGRAM = `${LOADS} Write the diagram without it.`;
/** The note has diagrams that load something: none of this may read as a wish to take that out. */
const HIS_DIAGRAM = `${LOADS} Leave what this diagram loads as it is, and add nothing that loads from the web.`;
const PICTURE = 'it holds a picture of the web that could not be turned into a plain link, and the note would ask that site whenever it is opened. Write the address as a link, [words](address), without an exclamation mark or a tag.';

/** Without one of these a text loads nothing. */
const MAY_LOAD = /!\[|<[a-z]|mermaid/i;

/** What one question may cost, in characters looked at beside those of the note itself, and how many places are tried one after the other. */
const EFFORT = 3_000_000;
const READINGS = 12;
const MOST_TRIES = 64;

interface Change {
  readonly from: number;
  readonly to: number;
  readonly text: string;
}

/**
 * `after` with every picture of the web that `before` did not load as a plain link: opening the note would else ask its
 * server each time, and tell it when, and whatever the Assistant wrote into the address. The same question is asked
 * again of the result; what still loads something new is refused.
 */
export function linkedPictures(before: string, after: string): LinkedPictures {
  if (!MAY_LOAD.test(after)) {
    return { text: after };
  }
  try {
    const effort = new Effort(EFFORT + READINGS * (before.length + after.length));
    const had = loadsOf(before, effort);
    const news = newLoads(before, had, effort);
    const { pictures, diagrams } = news(after);
    if (diagrams.length > 0) {
      return { refused: had.diagrams.length > 0 ? HIS_DIAGRAM : DIAGRAM };
    }
    return pictures.length === 0 ? { text: after } : asLinks(after, new Set(pictures), news, effort);
  } catch (error) {
    if (error instanceof TooMuch) {
      return { refused: PICTURE };
    }
    throw error;
  }
}

/** What a text would load that `before` did not. The record of a conversation that read text from others loads nothing (`recordsForeign`), as long as it says so. */
function newLoads(before: string, had: NoteLoads, effort: Effort): (after: string) => NoteLoads {
  const [pictures, diagrams] = [new Set(had.pictures), new Set(had.diagrams)];
  return (after) => {
    const now = loadsOf(after, effort);
    const opens = recordsForeign(before) && !recordsForeign(after);
    return opens ? now : { pictures: now.pictures.filter((one) => !pictures.has(one)), diagrams: now.diagrams.filter((one) => !diagrams.has(one)) };
  };
}

function asLinks(after: string, fresh: ReadonlySet<string>, news: (text: string) => NoteLoads, effort: Effort): LinkedPictures {
  let text = changed(after, plainOnes(after, fresh, effort));
  let left = news(text).pictures.length;
  // What is left is written in a way that is not known here. So each place that could be it is tried, from the end, for
  // the places before it to stay where they are.
  const tries = left === 0 ? [] : places(text, fresh, effort);
  if (tries.length > MOST_TRIES) {
    return { refused: PICTURE };
  }
  for (const place of tries) {
    const without = changed(text, [place]);
    const still = left === 0 ? 0 : news(without).pictures.length;
    [text, left] = still < left ? [without, still] : [text, left];
  }
  if (left > 0) {
    // One can hide the other: only without both is there none.
    text = changed(text, [...places(text, fresh, effort)].reverse());
    left = news(text).pictures.length;
  }
  return left === 0 ? { text } : { refused: PICTURE };
}

/** What certainly shows one of the addresses. */
function plainOnes(text: string, fresh: ReadonlySet<string>, effort: Effort): readonly Change[] {
  const { marks, isCode } = imageMarks(text, fresh);
  const images = marks.flatMap(({ at, loads }) => (loads === 'fresh' ? (withoutMark(text, at) ?? []) : []));
  const tags = tagsOf(text, fresh, effort).filter(({ from }) => !isCode(from));
  const bodyFrom = frontmatterEnd(text);
  return [...images, ...tags].filter(({ from }) => from >= bodyFrom).sort((a, b) => a.from - b.from);
}

/** An image without its `!`, and without those before it: each of them would make it an image again. Null: it is escaped, so it is a link. */
function withoutMark(text: string, at: number): Change | null {
  let from = at;
  while (text[from - 1] === '!') {
    from--;
  }
  const escaped = (/\\+$/.exec(text.slice(Math.max(0, from - 100), from))?.[0].length ?? 0) % 2 === 1;
  return escaped && from === at ? null : { from: escaped ? from + 1 : from, to: at + 1, text: '' };
}

/** From the last to the first: what may be an image, and the tags with one of the addresses. */
function places(text: string, fresh: ReadonlySet<string>, effort: Effort): readonly Change[] {
  const marks = imageMarks(text, fresh).marks.flatMap(({ at, loads }) => (loads === 'other' ? [] : (withoutMark(text, at) ?? [])));
  return [...marks, ...tagsOf(text, fresh, effort)].sort((a, b) => b.from - a.from);
}

function tagsOf(text: string, fresh: ReadonlySet<string>, effort: Effort): readonly Change[] {
  return htmlPictures(text, effort).flatMap(({ from, to, addresses }) => {
    const address = addresses.find((one) => fresh.has(one));
    return address === undefined ? [] : [{ from, to, text: `<a href="${address.replace(/["<>\s].*$/s, '')}">picture</a>` }];
  });
}

function changed(text: string, changes: readonly Change[]): string {
  let [out, at] = ['', 0];
  for (const change of changes) {
    if (change.from >= at) {
      out += text.slice(at, change.from) + change.text;
      at = change.to;
    }
  }
  return out + text.slice(at);
}
