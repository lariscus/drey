/**
 * What is offered while a `#tag` is typed, the same in the editor, the tag field and the quick capture slip: the tags
 * that start with what is typed, by use, then by name. The rest reads a plain text field, as the slip has one. Pure.
 */
import { blankCode } from './tag-grammar.js';
import { foldText } from './section-search/index.js';

export interface RankedTag {
  readonly tag: string;
  readonly count: number;
}

/** The token being typed: `from` is the place of the `#`, `to` the caret, `query` the name so far in lower case. */
export interface TagToken {
  readonly from: number;
  readonly to: number;
  readonly query: string;
}

/** `insert` over `from`..`to`, then the caret at `caret`. */
export interface TagEdit {
  readonly from: number;
  readonly to: number;
  readonly insert: string;
  readonly caret: number;
}

export const MAX_SUGGESTIONS = 8;

/** A name of the grammar, also one still being typed (`#project/`): after line start or a blank, up to the caret. */
const TYPED = /(?:^|\s)#(\p{L}[\p{L}\p{N}_/-]*)$/u;
const GOES_ON = /^[\p{L}\p{N}_/-]/u;

export function rankTags<T extends RankedTag>(tags: readonly T[], query: string): T[] {
  const typed = foldText(query);
  return tags.filter((entry) => foldText(entry.tag).startsWith(typed)).sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

/** The first rows of {@link rankTags}; a tag that is written out already stands first, as in the editor. */
export function suggestTags<T extends RankedTag>(tags: readonly T[], query: string): T[] {
  const ranked = rankTags(tags, query);
  const written = ranked.filter((entry) => entry.tag === query);
  return [...written, ...ranked.filter((entry) => entry.tag !== query)].slice(0, MAX_SUGGESTIONS);
}

/**
 * The tag being typed at `caret`, or null: a `#` and at least one letter (so no heading), at the end of its word, and
 * not in inline code or a code fence.
 */
export function tagTokenAt(text: string, caret: number): TagToken | null {
  const name = TYPED.exec(text.slice(0, caret))?.[1];
  if (name === undefined || GOES_ON.test(text.slice(caret, caret + 2))) {
    return null;
  }
  const from = caret - name.length - 1;
  return blankCode(text)[from] === '#' ? { from, to: caret, query: name.toLowerCase() } : null;
}

/**
 * Completes the token to `tag`, with the caret behind one blank; a blank that is there already is not doubled. Only the
 * missing letters are written where the typed ones fit, so undo gives back the caret and no selection.
 */
export function takeTag(text: string, { from, to }: TagToken, tag: string): TagEdit {
  const typed = text.slice(from + 1, to);
  const fits = tag.startsWith(typed);
  const blank = text[to] === ' ';
  const insert = `${fits ? tag.slice(typed.length) : `#${tag}`}${blank ? '' : ' '}`;
  const start = fits ? to : from;
  return { from: start, to, insert, caret: start + insert.length + (blank ? 1 : 0) };
}
