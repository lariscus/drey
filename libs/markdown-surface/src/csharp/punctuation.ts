import type { StringStream } from '@codemirror/language';
import { GENERIC_LIST } from './lexicon';
import { BEFORE_DECLARED_NAME, endScope, note, type CsState, type Kind } from './state';

/** Operators, longest first. `>` alone is left to `closeAngle` / the last alternative. */
const OPERATOR = /^(?:=>|\?\?=?|\?\.|&&|\|\||==|!=|<=|>=|<<=?|>>>?=?|\+\+|--|[-+*/%&|^]=?|->|::|[=<>!~?])/;

const ATTRIBUTE_AFTER_PAREN = /^\[\s*[A-Z][\w.]*\s*(?:\([^)]*\))?\s*\]\s*[A-Za-z_]/;
const ATTRIBUTE_START = /^\[\s*(?:[a-z]+\s*:\s*)?[A-Za-z_@]/;

/** A punctuation character or an operator: what it is, what it changes. Never returns without consuming. */
export function symbol(stream: StringStream, state: CsState): string {
  const ch = stream.peek() as string;
  switch (ch) {
    case '(':
      return openParen(stream, state);
    case ')':
      return closeParen(stream, state);
    case '[':
      return openBracket(stream, state);
    case ']':
      return closeBracket(stream, state);
    case '{':
      return openBrace(stream, state);
    case '}':
      return closeBrace(stream, state);
    case ';':
      return semicolon(stream, state);
    case ',':
      return comma(stream, state);
    case '.':
      stream.next();
      note(state, 'dot');
      return 'punctuation';
    case ':':
      return colon(stream, state);
    case '<':
      return openAngle(stream, state);
    case '>':
      return closeAngleOrOperator(stream, state);
    default:
      return operator(stream, state);
  }
}

function plain(stream: StringStream, state: CsState, kind: Kind): string {
  stream.next();
  note(state, kind);
  return 'punctuation';
}

function openParen(stream: StringStream, state: CsState): string {
  const declares =
    (state.prev === 'method' || state.prev === 'ctor') && BEFORE_DECLARED_NAME.has(state.prev2) || state.prev === 'typedef';
  stream.next();
  state.parens++;
  const hole = state.strings[state.strings.length - 1];
  if (hole !== undefined && hole.hole >= 0) {
    hole.parens++;
  }
  if (state.attr > 0) {
    state.attrParen++;
  }
  if (declares && state.declParen === 0) {
    state.declParen = state.parens;
    state.scopeBrace = state.braces;
    state.scopeOpen = false;
    state.params = [];
  }
  state.expect = 'none';
  state.angle = 0;
  note(state, 'lparen');
  return 'punctuation';
}

function closeParen(stream: StringStream, state: CsState): string {
  stream.next();
  state.parens = Math.max(0, state.parens - 1);
  const hole = state.strings[state.strings.length - 1];
  if (hole !== undefined && hole.hole >= 0 && hole.parens > 0) {
    hole.parens--;
  }
  state.attrParen = Math.max(0, state.attrParen - 1);
  if (state.declParen > 0 && state.parens < state.declParen) {
    state.declParen = 0;
  }
  note(state, 'rparen');
  return 'punctuation';
}

function openBracket(stream: StringStream, state: CsState): string {
  const rest = stream.string.slice(stream.pos);
  const after = state.prev;
  const attribute =
    state.attr > 0 ||
    ((after === 'none' || after === 'semi' || after === 'lbrace' || after === 'rbrace' || after === 'attrend') &&
      ATTRIBUTE_START.test(rest)) ||
    ((after === 'lparen' || after === 'comma') && ATTRIBUTE_AFTER_PAREN.test(rest));
  if (!attribute) {
    return plain(stream, state, 'op');
  }
  stream.next();
  state.attr++;
  if (state.attr === 1) {
    state.expect = 'attr';
    state.attrParen = 0;
  }
  note(state, 'op');
  return 'punctuation';
}

function closeBracket(stream: StringStream, state: CsState): string {
  stream.next();
  if (state.attr > 0) {
    state.attr--;
    state.expect = 'none';
    note(state, state.attr === 0 ? 'attrend' : 'rbracket');
    return 'punctuation';
  }
  note(state, 'rbracket');
  return 'punctuation';
}

function openBrace(stream: StringStream, state: CsState): string {
  stream.next();
  const hole = state.strings[state.strings.length - 1];
  if (hole !== undefined && hole.hole >= 0) {
    hole.hole++;
  }
  if (state.scopeBrace >= 0 && !state.scopeOpen && state.declParen === 0 && state.braces === state.scopeBrace) {
    state.scopeOpen = true;
  }
  state.braces++;
  state.header = false;
  state.baseList = false;
  state.expect = 'none';
  state.angle = 0;
  note(state, 'lbrace');
  return 'punctuation';
}

/** A `}` closes a block, or the hole of an interpolated string (which is part of that string's colour). */
function closeBrace(stream: StringStream, state: CsState): string {
  const hole = state.strings[state.strings.length - 1];
  if (hole !== undefined && hole.hole === 0 && hole.parens === 0) {
    stream.next();
    hole.hole = -1;
    return 'string';
  }
  if (hole !== undefined && hole.hole > 0) {
    hole.hole--;
  }
  stream.next();
  state.braces = Math.max(0, state.braces - 1);
  if (state.scopeBrace >= 0 && state.braces === state.scopeBrace && state.scopeOpen) {
    endScope(state);
  }
  note(state, 'rbrace');
  return 'punctuation';
}

function semicolon(stream: StringStream, state: CsState): string {
  stream.next();
  if (state.scopeBrace >= 0 && state.braces === state.scopeBrace && state.declParen === 0) {
    endScope(state);
  }
  state.header = false;
  state.baseList = false;
  state.expect = 'none';
  state.angle = 0;
  note(state, 'semi');
  return 'punctuation';
}

function comma(stream: StringStream, state: CsState): string {
  stream.next();
  if (state.header && state.baseList) {
    state.expect = 'type';
  } else if (state.attr > 0 && state.attrParen === 0) {
    state.expect = 'attr';
  }
  note(state, 'comma');
  return 'punctuation';
}

/** A `:` is the start of a base list in a type's header, the format specifier of an interpolation hole, or just a colon. */
function colon(stream: StringStream, state: CsState): string {
  const hole = state.strings[state.strings.length - 1];
  if (hole !== undefined && hole.hole === 0 && hole.parens === 0 && !stream.match(/^::/, false)) {
    stream.next();
    hole.spec = true;
    return 'string';
  }
  if (stream.match('::')) {
    note(state, 'dot');
    return 'operator';
  }
  stream.next();
  if (state.header) {
    state.baseList = true;
    state.expect = 'type';
  }
  note(state, 'colon');
  return 'punctuation';
}

function openAngle(stream: StringStream, state: CsState): string {
  const before = stream.pos > 0 ? (stream.string[stream.pos - 1] as string) : ' ';
  const afterType = state.prev === 'type' || state.prev === 'method' || state.prev === 'typedef';
  if (afterType && /\w/.test(before) && stream.match(GENERIC_LIST, false)) {
    stream.next();
    state.angle++;
    note(state, 'op');
    return 'operator';
  }
  return operator(stream, state);
}

function closeAngleOrOperator(stream: StringStream, state: CsState): string {
  if (state.angle > 0) {
    stream.next();
    state.angle--;
    note(state, 'gt');
    return 'operator';
  }
  return operator(stream, state);
}

function operator(stream: StringStream, state: CsState): string {
  if (!stream.match(OPERATOR)) {
    stream.next();
  }
  const text = stream.current();
  state.expect = state.expect === 'ns' && text === '=' ? 'none' : state.expect;
  note(state, text === '?.' ? 'dot' : 'op');
  return 'operator';
}
