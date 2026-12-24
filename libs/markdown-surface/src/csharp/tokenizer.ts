import type { StringStream } from '@codemirror/language';
import { symbol } from './punctuation';
import { blockComment, charLiteral, formatSpec, openString, stringText } from './strings';
import { note, type CsState } from './state';
import { WORD, name } from './words';

const NUMBER =
  /^(?:0[xX][0-9a-fA-F_]+|0[bB][01_]+|\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+-]?\d+)?|\.\d[\d_]*(?:[eE][+-]?\d+)?)(?:[uU][lL]?|[lL][uU]?|[fFdDmM])?/;

/** At the start of a line: a string that cannot go on to the next (a plain one) ends, a generic list that did not close is dropped. */
function startOfLine(state: CsState): void {
  while (state.strings.length > 0 && state.strings[state.strings.length - 1]?.kind === 'plain') {
    state.strings.pop();
  }
  state.angle = 0;
}

/** The next token of the line, or null for white space. Always consumes something; never throws. */
export function token(stream: StringStream, state: CsState): string | null {
  if (stream.sol()) {
    startOfLine(state);
  }
  if (state.comment !== 'none') {
    return blockComment(stream, state);
  }
  const top = state.strings[state.strings.length - 1];
  if (top !== undefined && top.hole < 0) {
    return stringText(stream, state, top);
  }
  if (top !== undefined && top.spec) {
    return formatSpec(stream, top);
  }
  if (stream.eatSpace()) {
    return null;
  }
  return code(stream, state);
}

/** A blank line ends the strings that end with their line. */
export function blankLine(state: CsState): void {
  startOfLine(state);
}

function code(stream: StringStream, state: CsState): string {
  const ch = stream.peek() as string;
  if (ch === '/') {
    const comment = slash(stream, state);
    if (comment !== null) {
      return comment;
    }
  }
  if (ch === '#' && stream.string.slice(0, stream.pos).trim() === '') {
    stream.skipToEnd();
    return 'meta';
  }
  if (ch === '"' || ch === '$' || ch === '@') {
    const opened = openString(stream, state);
    if (opened !== null) {
      return opened;
    }
  }
  if (ch === "'") {
    return charLiteral(stream, state);
  }
  if (/\d/.test(ch) || (ch === '.' && /\d/.test(stream.string[stream.pos + 1] ?? ''))) {
    stream.match(NUMBER);
    note(state, 'literal');
    return 'number';
  }
  const word = stream.match(WORD) as RegExpMatchArray | null;
  return word === null ? symbol(stream, state) : name(stream, state, word[0]);
}

/** A line comment (`//`, doc `///`) to the end of the line, a block comment (doc: two stars) across lines; null when the slash is an operator. */
function slash(stream: StringStream, state: CsState): string | null {
  if (stream.match('///')) {
    stream.skipToEnd();
    return 'docComment';
  }
  if (stream.match('//')) {
    stream.skipToEnd();
    return 'comment';
  }
  if (stream.match('/*')) {
    state.comment = stream.match(/^\*(?!\/)/, false) ? 'doc' : 'block';
    return blockComment(stream, state);
  }
  return null;
}
