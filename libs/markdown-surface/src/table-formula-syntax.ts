/**
 * The grammar of a table cell formula (req-597): the half of
 * `table-formula.ts` that reads one formula -- a hand-written tokenizer and
 * a recursive-descent parser. Nothing here evaluates, and nothing is `eval`:
 * the renderer's CSP forbids it.
 *
 *     formula    "=" expr
 *     expr       term (("+" | "-") term)*
 *     term       unary (("*" | "/") unary)*
 *     unary      "-" unary | atom
 *     atom       number | "(" expr ")" | aggregate | column
 *     aggregate  ("SUM" | "AVG" | "MIN" | "MAX" | "COUNT") "(" column ")"
 *     column     name | "[" name "]"
 *
 * Whitespace between tokens is free. A number is digits with `.` or `,` as
 * its decimal mark; a name starts with a letter or `_`, a bracketed name may
 * hold anything but `]` (a header with spaces or marks). A name followed by
 * `(` is an aggregate -- any other call is a parse error. What does not fit
 * the grammar throws a `FormulaFault`.
 */

export type Aggregate = 'SUM' | 'AVG' | 'MIN' | 'MAX' | 'COUNT';
type BinOp = '+' | '-' | '*' | '/';
type Operator = BinOp | '(' | ')';

/** A formula read: what it is made of, column names not yet resolved. */
export type Expr =
  | { readonly kind: 'number'; readonly value: number }
  | { readonly kind: 'cell'; readonly column: string }
  | { readonly kind: 'aggregate'; readonly fn: Aggregate; readonly column: string }
  | { readonly kind: 'negate'; readonly arg: Expr }
  | { readonly kind: 'binary'; readonly op: BinOp; readonly left: Expr; readonly right: Expr };

type Token =
  | { readonly kind: 'number'; readonly value: number }
  | { readonly kind: 'name'; readonly name: string }
  | { readonly kind: 'op'; readonly op: Operator }
  | { readonly kind: 'end' };

const AGGREGATES: readonly Aggregate[] = ['SUM', 'AVG', 'MIN', 'MAX', 'COUNT'];
const OPERATORS: readonly Operator[] = ['+', '-', '*', '/', '(', ')'];
const NUMBER_TOKEN = /^(?:\d+(?:[.,]\d*)?|[.,]\d+)/;
const NAME = /^[\p{L}_][\p{L}\p{N}_]*/u;
const END: Token = { kind: 'end' };

/** Why a formula has no value; the host names the reason in its catalog. */
export type FormulaError = 'unknown_column' | 'parse_error' | 'division_by_zero' | 'cycle';

/** A formula that cannot be evaluated; thrown, and caught within its own evaluation. */
export class FormulaFault extends Error {
  constructor(readonly kind: FormulaError) {
    super(kind);
  }
}

function operatorOf(ch: string): Operator | null {
  return OPERATORS.find((op) => op === ch) ?? null;
}

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let at = 0;
  while (at < source.length) {
    const ch = source[at];
    if (/\s/.test(ch)) {
      at += 1;
      continue;
    }
    const rest = source.slice(at);
    const number = NUMBER_TOKEN.exec(rest)?.[0];
    const op = operatorOf(ch);
    if (number !== undefined) {
      tokens.push({ kind: 'number', value: Number(number.replace(',', '.')) });
      at += number.length;
    } else if (op !== null) {
      tokens.push({ kind: 'op', op });
      at += 1;
    } else if (ch === '[') {
      const end = source.indexOf(']', at + 1);
      if (end < 0) {
        throw new FormulaFault('parse_error');
      }
      tokens.push({ kind: 'name', name: source.slice(at + 1, end).trim() });
      at = end + 1;
    } else if (NAME.test(rest)) {
      const name = NAME.exec(rest)?.[0] ?? '';
      tokens.push({ kind: 'name', name });
      at += name.length;
    } else {
      throw new FormulaFault('parse_error');
    }
  }
  tokens.push(END);
  return tokens;
}

/** Recursive descent over the tokens, left to right for operators of one rank. */
class Parser {
  private readonly tokens: Token[];
  private at = 0;

  constructor(source: string) {
    this.tokens = tokenize(source);
  }

  parse(): Expr {
    const expr = this.sum();
    if (this.peek().kind !== 'end') {
      throw new FormulaFault('parse_error');
    }
    return expr;
  }

  /** The token ahead; past the end it stays the end token. */
  private peek(): Token {
    return this.tokens[Math.min(this.at, this.tokens.length - 1)];
  }

  /** Consumes the operator `op` when it is the token ahead. */
  private take(op: Operator): boolean {
    const ahead = this.peek();
    if (ahead.kind !== 'op' || ahead.op !== op) {
      return false;
    }
    this.at += 1;
    return true;
  }

  private next(): Token {
    const token = this.peek();
    if (token.kind !== 'end') {
      this.at += 1;
    }
    return token;
  }

  private sum(): Expr {
    return this.chain(['+', '-'], () => this.product());
  }

  private product(): Expr {
    return this.chain(['*', '/'], () => this.unary());
  }

  /** `next (op next)*`. */
  private chain(ops: readonly BinOp[], next: () => Expr): Expr {
    let left = next();
    for (let op = this.binOpAhead(ops); op !== null; op = this.binOpAhead(ops)) {
      this.at += 1;
      left = { kind: 'binary', op, left, right: next() };
    }
    return left;
  }

  private binOpAhead(ops: readonly BinOp[]): BinOp | null {
    const ahead = this.peek();
    if (ahead.kind !== 'op' || ahead.op === '(' || ahead.op === ')') {
      return null;
    }
    return ops.includes(ahead.op) ? ahead.op : null;
  }

  private unary(): Expr {
    return this.take('-') ? { kind: 'negate', arg: this.unary() } : this.atom();
  }

  private atom(): Expr {
    const token = this.next();
    if (token.kind === 'number') {
      return { kind: 'number', value: token.value };
    }
    if (token.kind === 'name') {
      return this.reference(token.name);
    }
    if (token.kind === 'op' && token.op === '(') {
      const inner = this.sum();
      if (this.take(')')) {
        return inner;
      }
    }
    throw new FormulaFault('parse_error');
  }

  /** A name is a column -- an aggregate when `(` follows one of the five. */
  private reference(name: string): Expr {
    if (!this.take('(')) {
      return { kind: 'cell', column: name };
    }
    const fn = AGGREGATES.find((candidate) => candidate === name.toUpperCase());
    const column = this.next();
    if (fn === undefined || column.kind !== 'name' || !this.take(')')) {
      throw new FormulaFault('parse_error');
    }
    return { kind: 'aggregate', fn, column: column.name };
  }
}

/** Reads a cell's formula: the cell's source, its leading `=` included or not. */
export function parseFormula(source: string): Expr {
  const text = source.trim();
  return new Parser(text.startsWith('=') ? text.slice(1) : text).parse();
}
