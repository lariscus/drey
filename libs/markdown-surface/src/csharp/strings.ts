import type { StringStream } from '@codemirror/language';
import { note, type CsState, type StringContext } from './state';

/** The text of an open string, up to and including what ends it or opens a hole; the whole rest of the line otherwise. */
export function stringText(stream: StringStream, state: CsState, top: StringContext): string {
  while (!stream.eol()) {
    const ch = stream.next() as string;
    if (top.kind === 'raw' ? rawEnds(stream, top, ch) : textEnds(stream, top, ch)) {
      state.strings.pop();
      note(state, 'literal');
      return 'string';
    }
    if (top.interpolated && ch === '{' && !stream.eat('{')) {
      top.hole = 0;
      top.parens = 0;
      return 'string';
    }
  }
  return 'string';
}

function textEnds(stream: StringStream, top: StringContext, ch: string): boolean {
  if (ch === '\\' && top.kind === 'plain') {
    stream.next();
    return false;
  }
  return ch === '"' && !(top.kind === 'verbatim' && stream.eat('"'));
}

function rawEnds(stream: StringStream, top: StringContext, ch: string): boolean {
  if (ch !== '"') {
    return false;
  }
  let run = 1;
  while (stream.eat('"')) {
    run++;
  }
  return run >= top.quotes;
}

/** The format specifier of a hole (`:d` in `{today:d}`), up to the `}` that closes it. */
export function formatSpec(stream: StringStream, top: StringContext): string {
  while (!stream.eol() && stream.peek() !== '}') {
    stream.next();
  }
  if (stream.eat('}')) {
    top.hole = -1;
    top.spec = false;
  }
  return 'string';
}

const OPENER = /^(\$@|@\$|\$|@)?(?=")/;

/** A string that opens here, or null. The opening delimiter is the token; the text comes with the next call. */
export function openString(stream: StringStream, state: CsState): string | null {
  const prefix = stream.match(OPENER, false) as RegExpMatchArray | null;
  if (prefix === null) {
    return null;
  }
  const flags = prefix[1] ?? '';
  stream.pos += flags.length;
  const interpolated = flags.includes('$');
  if (flags.includes('@')) {
    stream.next();
    push(state, 'verbatim', interpolated, 1);
    return 'string';
  }
  let quotes = 0;
  while (stream.eat('"')) {
    quotes++;
  }
  if (quotes === 2) {
    note(state, 'literal');
    return 'string';
  }
  push(state, quotes >= 3 ? 'raw' : 'plain', interpolated && quotes < 3, quotes);
  return 'string';
}

function push(state: CsState, kind: StringContext['kind'], interpolated: boolean, quotes: number): void {
  state.strings.push({ kind, interpolated, quotes, hole: -1, parens: 0, spec: false });
}

/** A block comment's continuation: up to and including the `*` and `/` that end it. */
export function blockComment(stream: StringStream, state: CsState): string {
  while (!stream.eol()) {
    if (stream.next() === '*' && stream.eat('/')) {
      const name = state.comment === 'doc' ? 'docComment' : 'comment';
      state.comment = 'none';
      return name;
    }
  }
  return state.comment === 'doc' ? 'docComment' : 'comment';
}

const CHAR = /^'(?:\\(?:u[0-9a-fA-F]{4}|x[0-9a-fA-F]{1,4}|.)|[^\\'])'/;

/** A character literal, or the lone quote of one that does not close. */
export function charLiteral(stream: StringStream, state: CsState): string {
  if (!stream.match(CHAR)) {
    stream.next();
  }
  note(state, 'literal');
  return 'character';
}
