import { recordsForeign } from '../foreign-record';
import { imagesOf } from '../link-syntax';
import { remoteAddress } from './address';
import { Effort, htmlPictures, TooMuch } from './html-pictures';
import { loadsOf, type NoteLoads } from './loads';

/** `after` without what a note must not load; `refused`: it cannot be had without, and why, for the model. */
export type LinkedPictures = { readonly text: string } | { readonly refused: string };

const DIAGRAM = 'a Mermaid diagram in it loads something from the web (a node with img, a picture tag, or a style with an address), and the note would ask that site whenever it is opened. Write the diagram without it.';
const PICTURE = 'it holds a picture of the web that could not be turned into a plain link, and the note would ask that site whenever it is opened. Write the address as a link, [words](address), without an exclamation mark or a tag.';

/** Without one of these a text loads nothing. */
const MAY_LOAD = /!\[|<[a-z]|mermaid/i;

/** What one question may cost, in characters looked at beside those of the note itself, and how many places are tried one after the other. */
const EFFORT = 12_000_000;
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
    const news = newLoads(before, new Effort(EFFORT + 4 * (before.length + after.length)));
    const { pictures, diagrams } = news(after);
    if (diagrams.length > 0) {
      return { refused: DIAGRAM };
    }
    return pictures.length === 0 ? { text: after } : asLinks(after, new Set(pictures), news);
  } catch (error) {
    if (error instanceof TooMuch) {
      return { refused: PICTURE };
    }
    throw error;
  }
}

/** What a text would load that `before` did not. The record of a conversation that read text from others loads nothing (`recordsForeign`), as long as it says so. */
function newLoads(before: string, effort: Effort): (after: string) => NoteLoads {
  const had = loadsOf(before, effort);
  const [pictures, diagrams] = [new Set(had.pictures), new Set(had.diagrams)];
  return (after) => {
    const now = loadsOf(after, effort);
    const opens = recordsForeign(before) && !recordsForeign(after);
    return opens ? now : { pictures: now.pictures.filter((one) => !pictures.has(one)), diagrams: now.diagrams.filter((one) => !diagrams.has(one)) };
  };
}

function asLinks(after: string, fresh: ReadonlySet<string>, news: (text: string) => NoteLoads): LinkedPictures {
  const { images } = imagesOf(after);
  const known = images.map(({ from, target }) => ({ from, address: remoteAddress(target) }));
  let text = changed(after, known.filter(({ address }) => address !== null && fresh.has(address)).map(({ from }) => withoutMark(after, from)));
  let left = news(text).pictures.length;
  // What is left is written in a way that is not known here. So each place that could be it is tried, from the end, for
  // the places before it to stay where they are.
  const tries = left === 0 ? [] : places(text, fresh);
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
    text = changed(text, [...places(text, fresh)].reverse());
    left = news(text).pictures.length;
  }
  return left === 0 ? { text } : { refused: PICTURE };
}

/** An image without its `!`, and without those before it: each of them would make it an image again. */
function withoutMark(text: string, at: number): Change {
  let from = at;
  while (text[from - 1] === '!') {
    from--;
  }
  const escaped = (/\\+$/.exec(text.slice(Math.max(0, from - 100), from))?.[0].length ?? 0) % 2 === 1;
  return { from: escaped && from < at ? from + 1 : from, to: at + 1, text: '' };
}

/** From the last to the first: what may be an image, and the tags with one of the addresses. */
function places(text: string, fresh: ReadonlySet<string>): readonly Change[] {
  const local = new Set(imagesOf(text).images.filter(({ target }) => remoteAddress(target) === null).map(({ from }) => from));
  const marks = [...text.matchAll(/!\[/g)].filter(({ index }) => !local.has(index)).map(({ index }) => withoutMark(text, index));
  const tags = htmlPictures(text, new Effort(EFFORT)).flatMap(({ from, to, addresses }) => {
    const address = addresses.find((one) => fresh.has(one));
    return address === undefined ? [] : [{ from, to, text: `<a href="${address.replace(/["<>\s].*$/s, '')}">picture</a>` }];
  });
  return [...marks, ...tags].sort((a, b) => b.from - a.from);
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
