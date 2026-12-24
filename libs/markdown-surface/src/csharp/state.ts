/** What the last significant token was: what the next one's classification looks at. */
export type Kind =
  | 'none' | 'ident' | 'type' | 'typedef' | 'method' | 'ctor' | 'modifier' | 'keyword' | 'dot' | 'lparen' | 'rparen'
  | 'lbrace' | 'rbrace' | 'rbracket' | 'attrend' | 'semi' | 'comma' | 'colon' | 'op' | 'gt' | 'literal';

/** What the next name is expected to be, after a word that announces it. */
export type Expect = 'none' | 'typedef' | 'ifacedef' | 'type' | 'ns' | 'attr';

/** One open string: the text mode (`hole` -1) or the `{...}` hole of an interpolated one (brace depth, 0 and up). */
export interface StringContext {
  readonly kind: 'plain' | 'verbatim' | 'raw';
  readonly interpolated: boolean;
  /** Raw strings: the number of quotes that opened it. */
  readonly quotes: number;
  hole: number;
  parens: number;
  /** In a hole after the `:` of a format specifier. */
  spec: boolean;
}

export interface CsState {
  strings: StringContext[];
  comment: 'none' | 'block' | 'doc';
  prev: Kind;
  prev2: Kind;
  expect: Expect;
  /** Between `class` / `struct` / `record` / `interface` / `enum` and the `{` or `;`. */
  header: boolean;
  /** In the header, after the `:` or a `,` of the base list (and after a `where T :`). */
  baseList: boolean;
  /** The name of the last type declared: a call of it is a constructor. */
  lastType: string;
  /** Open `<` of generic lists. */
  angle: number;
  parens: number;
  braces: number;
  /** Depth of `[` in an attribute list, 0 outside one; `attrParen` the `(` depth inside it. */
  attr: number;
  attrParen: number;
  /** The `(` depth of a method's parameter list while it is read, 0 outside. */
  declParen: number;
  /** The brace depth of the declaration whose parameters are in scope, -1 when none. */
  scopeBrace: number;
  scopeOpen: boolean;
  params: string[];
}

export function startState(): CsState {
  return {
    strings: [], comment: 'none', prev: 'none', prev2: 'none', expect: 'none', header: false, baseList: false,
    lastType: '', angle: 0, parens: 0, braces: 0, attr: 0, attrParen: 0, declParen: 0, scopeBrace: -1,
    scopeOpen: false, params: [],
  };
}

export function copyState(state: CsState): CsState {
  return { ...state, strings: state.strings.map((one) => ({ ...one })), params: [...state.params] };
}

/** Records a significant token. */
export function note(state: CsState, kind: Kind): void {
  state.prev2 = state.prev;
  state.prev = kind;
}

/** What may stand before a method's name for the `(` after it to open a declaration's parameter list. */
export const BEFORE_DECLARED_NAME: ReadonlySet<Kind> = new Set<Kind>(['modifier', 'type', 'gt', 'rbracket', 'attrend']);

/** What a parameter's name may follow. */
export const BEFORE_PARAM_NAME: ReadonlySet<Kind> = new Set<Kind>(['type', 'gt', 'rbracket']);

export function endScope(state: CsState): void {
  state.scopeBrace = -1;
  state.scopeOpen = false;
  state.params = [];
}
