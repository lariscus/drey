import type { StringStream } from '@codemirror/language';
import {
  ATOMS, BUILTIN_TYPES, CONTROL_KEYWORDS, GENERIC_LIST, MODIFIERS, NOT_A_DECLARED_NAME, SELF_KEYWORDS, isKeyword,
  looksLikeField, looksLikeInterface,
} from './lexicon';
import { BEFORE_PARAM_NAME, note, type CsState, type Kind } from './state';

export const WORD = /^@?[A-Za-z_\u00C0-\uFFFF][\w\u00C0-\uFFFF]*/;

/** A name followed by `(` or by a generic list and `(`: a call or a declaration of a method. */
function isCall(stream: StringStream): boolean {
  if (stream.match(/^\(/, false)) {
    return true;
  }
  const generic = stream.match(GENERIC_LIST, false) as RegExpMatchArray | null;
  return generic !== null && /^\s*\(/.test(stream.string.slice(stream.pos + generic[0].length));
}

const followedBy = (stream: StringStream, pattern: RegExp): boolean => stream.match(pattern, false) !== null;

/** `Type name`: a capitalised name, optional `[]` / `?`, then a name that is not one of the words of an expression. */
function precedesDeclaredName(stream: StringStream): boolean {
  const next = stream.match(/^(?:\[\s*\]|\?)*[ \t]+(@?[A-Za-z_]\w*)/, false) as RegExpMatchArray | null;
  return next !== null && !NOT_A_DECLARED_NAME.has(next[1] as string);
}

const typeTag = (name: string): string => (looksLikeInterface(name) ? 'interfaceName' : 'typeName');

/** The token a name gets, and what it counts as for the token after it. */
export function name(stream: StringStream, state: CsState, word: string): string {
  const bare = word.replace(/^@/, '');
  const afterDot = state.prev === 'dot';
  if (afterDot && state.expect !== 'ns' && state.expect !== 'type' && state.expect !== 'attr') {
    note(state, 'ident');
    return isCall(stream) ? 'method' : 'propertyName';
  }
  if (!word.startsWith('@') && isKeyword(bare)) {
    return keyword(state, bare);
  }
  return expected(stream, state, bare) ?? classify(stream, state, bare);
}

function keyword(state: CsState, word: string): string {
  const tag = keywordTag(word);
  if (state.expect === 'type' && !(word === 'not' || word === 'and' || word === 'or')) {
    state.expect = 'none';
  }
  if (state.expect === 'ns' && (word === 'var' || word === 'await')) {
    state.expect = 'none';
  }
  if (word === 'class' || word === 'struct' || word === 'record' || word === 'enum' || word === 'interface') {
    if (!state.baseList) {
      state.header = true;
      state.expect = word === 'interface' ? 'ifacedef' : 'typedef';
    }
  } else if (word === 'new' || word === 'is' || word === 'as') {
    state.expect = 'type';
  } else if (word === 'namespace' || word === 'using') {
    state.expect = 'ns';
  } else if (word === 'where' && state.header) {
    state.baseList = false;
    state.expect = 'type';
  }
  note(state, BUILTIN_TYPES.has(word) ? 'type' : MODIFIERS.has(word) ? 'modifier' : 'keyword');
  return tag;
}

function keywordTag(word: string): string {
  if (CONTROL_KEYWORDS.has(word)) {
    return 'controlKeyword';
  }
  if (BUILTIN_TYPES.has(word)) {
    return 'builtinType';
  }
  return ATOMS.has(word) ? 'atom' : SELF_KEYWORDS.has(word) ? 'self' : 'keyword';
}

/** A name that a word before it announced: a type being declared, a namespace, a type in a type position, an attribute. */
function expected(stream: StringStream, state: CsState, word: string): string | null {
  switch (state.expect) {
    case 'typedef':
    case 'ifacedef': {
      const tag = state.expect === 'ifacedef' ? 'interfaceName' : 'typeName';
      state.expect = 'none';
      state.lastType = word;
      note(state, 'typedef');
      return tag;
    }
    case 'ns':
      note(state, 'ident');
      return 'namespace';
    case 'attr':
      note(state, 'ident');
      return followedBy(stream, /^\s*:(?!:)/) ? 'keyword' : 'attrName';
    case 'type':
      return typePosition(stream, state, word);
    default:
      return null;
  }
}

function typePosition(stream: StringStream, state: CsState, word: string): string {
  if (followedBy(stream, /^\.\s*[A-Za-z_]/)) {
    note(state, 'ident');
    return 'namespace';
  }
  state.expect = 'none';
  note(state, 'type');
  return typeTag(word);
}

/** A name with nothing announcing it: by its neighbours and its spelling. */
function classify(stream: StringStream, state: CsState, word: string): string {
  const parameter = asParameter(stream, state, word);
  if (parameter !== null) {
    return parameter;
  }
  if (isCall(stream)) {
    const ctor = word === state.lastType;
    note(state, ctor ? 'ctor' : 'method');
    return ctor ? 'typeName' : 'method';
  }
  if (looksLikeField(word)) {
    note(state, 'ident');
    return 'field';
  }
  const pascalType = /^[A-Z]/.test(word) && (followedBy(stream, GENERIC_LIST) || precedesDeclaredName(stream));
  if (state.angle > 0 || looksLikeInterface(word) || pascalType) {
    note(state, 'type');
    return typeTag(word);
  }
  note(state, 'ident');
  return 'variableName';
}

/** A parameter at its declaration (a name after a type in a declaration's parameter list), or a use of one in the body. */
function asParameter(stream: StringStream, state: CsState, word: string): string | null {
  const declared =
    state.declParen > 0 && state.parens === state.declParen && BEFORE_PARAM_NAME.has(state.prev as Kind);
  if (declared) {
    state.params.push(word);
  } else if (!state.params.includes(word) || followedBy(stream, /^\s*:(?!:)/)) {
    return null;
  }
  note(state, 'ident');
  return 'parameter';
}
