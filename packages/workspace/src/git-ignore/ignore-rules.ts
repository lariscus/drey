/**
 * The lines of one `.gitignore`, matched as git matches them (`gitignore(5)`, git's `wildmatch.c` and `dir.c`). Pure,
 * and without regular expressions for a pattern: the file may come from a cloned repository, and no pattern in it may
 * make a match take long.
 *
 * git compares bytes, so patterns and paths are strings of UTF-8 bytes here ({@link bytesOf}): `?` stands for one byte
 * of an umlaut, and only A to Z have another case.
 */

type CharTest = (char: string) => boolean;

/** One place in a pattern segment: a star, or what a byte must be. */
type Token = '*' | CharTest;

/** A folder name in a pattern: `**` for any number of folders, else its tokens. */
type Segment = '**' | readonly Token[];

export interface IgnoreRule {
  /** A line with `!`: what it matches is taken back in. */
  readonly negated: boolean;
  readonly foldersOnly: boolean;
  /** Without a slash in the line the name alone counts, at any depth. */
  readonly nameOnly: boolean;
  readonly segments: readonly Segment[];
}

const POSIX: Readonly<Record<string, RegExp>> = {
  alnum: /[a-zA-Z0-9]/,
  alpha: /[a-zA-Z]/,
  blank: /[ \t]/,
  cntrl: /[\x00-\x1f\x7f]/,
  digit: /[0-9]/,
  graph: /[!-~]/,
  lower: /[a-z]/,
  print: /[ -~]/,
  punct: /[!-/:-@[-`{-~]/,
  space: /[ \t\n\v\f\r]/,
  upper: /[A-Z]/,
  xdigit: /[0-9a-fA-F]/,
};

/** `text` as git reads it: one character for each byte. */
export function bytesOf(text: string): string {
  return /^[\x00-\x7f]*$/.test(text) ? text : Buffer.from(text, 'utf8').toString('latin1');
}

/** Lower case as git folds it: A to Z and nothing else. */
export function foldAscii(text: string): string {
  return text.replace(/[A-Z]+/g, (upper) => upper.toLowerCase());
}

interface Found {
  readonly test: CharTest;
  readonly end: number;
}

/** A `[:name:]` at `at`; null for an unknown name or an open end, undefined when there is none. */
function posixClass(text: string, at: number, foldCase: boolean): Found | null | undefined {
  if (!text.startsWith('[:', at)) {
    return undefined;
  }
  const close = text.indexOf(']', at + 2);
  if (close === -1) {
    return null;
  }
  if (close === at + 2 || text[close - 1] !== ':') {
    return undefined;
  }
  const name = text.slice(at + 2, close - 1);
  const known = Object.hasOwn(POSIX, name) ? POSIX[foldCase && name === 'upper' ? 'alpha' : name] : undefined;
  return known === undefined ? null : { test: (char) => known.test(char), end: close + 1 };
}

/** One character of a class, or a range `a-z`; null at the end of the text. */
function classRange(text: string, start: number, foldCase: boolean): Found | null {
  let at = text[start] === '\\' ? start + 1 : start;
  const from = text[at];
  if (from === undefined) {
    return null;
  }
  at += 1;
  if (text[at] !== '-' || text[at + 1] === undefined || text[at + 1] === ']') {
    return { test: (char) => char === from, end: at };
  }
  at += text[at + 1] === '\\' ? 2 : 1;
  const to = text[at];
  if (to === undefined) {
    return null;
  }
  const within = (char: string): boolean => char >= from && char <= to;
  return { test: (char) => within(char) || (foldCase && /[a-z]/.test(char) && within(char.toUpperCase())), end: at + 1 };
}

/** The `[...]` that opens at `start`, a slash in it included; null when it is not closed or names no known class. */
function charClass(text: string, start: number, foldCase: boolean): Found | null {
  let at = start + 1;
  const negated = text[at] === '!' || text[at] === '^';
  at += negated ? 1 : 0;
  const tests: CharTest[] = [];
  for (let first = true; text[at] !== ']' || first; first = false) {
    const named = posixClass(text, at, foldCase);
    const found = named === undefined ? classRange(text, at, foldCase) : named;
    if (found === null) {
      return null;
    }
    tests.push(found.test);
    at = found.end;
  }
  return { test: (char) => tests.some((test) => test(char)) !== negated, end: at + 1 };
}

/** The literal character at `at`, an escaped one included; null for a `\` at the end. */
function literal(text: string, at: number, foldCase: boolean): Found | null {
  const start = text[at] === '\\' ? at + 1 : at;
  const char = text[start];
  if (char === undefined) {
    return null;
  }
  const wanted = foldCase ? foldAscii(char) : char;
  return { test: (other) => other === wanted, end: start + 1 };
}

/** The token at `at`, which is neither a star nor a slash. */
function tokenAt(text: string, at: number, foldCase: boolean): Found | null {
  if (text[at] === '?') {
    return { test: () => true, end: at + 1 };
  }
  return text[at] === '[' ? charClass(text, at, foldCase) : literal(text, at, foldCase);
}

const isSlash = (text: string, at: number): boolean => text[at] === '/' || (text[at] === '\\' && text[at + 1] === '/');

/** The folder name that begins at `start`, and where it ends; null for a pattern git matches with nothing. */
function segmentAt(text: string, start: number, foldCase: boolean): { readonly segment: Segment; readonly end: number } | null {
  const tokens: Token[] = [];
  let at = start;
  while (at < text.length && !isSlash(text, at)) {
    if (text[at] === '*') {
      const from = at;
      while (text[at] === '*') {
        at += 1;
      }
      if (from === start && at - from > 1 && (at === text.length || isSlash(text, at))) {
        return { segment: '**', end: at };
      }
      tokens.push('*');
      continue;
    }
    const found = tokenAt(text, at, foldCase);
    if (found === null) {
      return null;
    }
    tokens.push(found.test);
    at = found.end;
  }
  return { segment: tokens, end: at };
}

function segmentsOf(pattern: string, foldCase: boolean): readonly Segment[] | null {
  const segments: Segment[] = [];
  for (let at = 0; ; ) {
    const found = segmentAt(pattern, at, foldCase);
    if (found === null) {
      return null;
    }
    segments.push(found.segment);
    if (found.end >= pattern.length) {
      return segments;
    }
    at = found.end + (pattern[found.end] === '\\' ? 2 : 1);
  }
}

/** A space at the end counts only behind a `\` that is not itself escaped. */
function withoutTrailingSpaces(line: string): string {
  let end = line.length;
  while (end > 0 && line[end - 1] === ' ') {
    end -= 1;
  }
  let slashes = 0;
  while (line[end - 1 - slashes] === '\\') {
    slashes += 1;
  }
  return line.slice(0, end < line.length && slashes % 2 === 1 ? end + 1 : end);
}

function ruleOf(line: string, foldCase: boolean): IgnoreRule | null {
  let pattern = withoutTrailingSpaces(line);
  if (pattern === '' || pattern.startsWith('#')) {
    return null;
  }
  const negated = pattern.startsWith('!');
  pattern = negated ? pattern.slice(1) : pattern;
  const foldersOnly = pattern.endsWith('/');
  pattern = foldersOnly ? pattern.slice(0, -1) : pattern;
  const nameOnly = !pattern.includes('/');
  pattern = pattern.replace(/^\//, '');
  const segments = pattern === '' ? null : segmentsOf(pattern, foldCase);
  return segments === null ? null : { negated, foldersOnly, nameOnly, segments };
}

/** The rules of a `.gitignore`, in the file's order. `foldCase`: A to Z match whatever their case (Windows, macOS). */
export function parseIgnoreFile(text: string, foldCase: boolean): readonly IgnoreRule[] {
  return bytesOf(text.replace(/^\uFEFF/, ''))
    .split('\n')
    .flatMap((line) => ruleOf(line.endsWith('\r') ? line.slice(0, -1) : line, foldCase) ?? []);
}

/**
 * Whether `items` fit `pattern`, where a wild part stands for any number of items. Only the last wild part is ever
 * tried again, which is enough and keeps the work at length times length.
 */
function fits<P, I>(pattern: readonly P[], items: ArrayLike<I>, isWild: (part: P) => boolean, matches: (part: P, item: I) => boolean): boolean {
  let part = 0;
  let item = 0;
  let wild = -1;
  let retry = 0;
  while (item < items.length) {
    if (part < pattern.length && isWild(pattern[part])) {
      wild = part++;
      retry = item;
    } else if (part < pattern.length && matches(pattern[part], items[item])) {
      part += 1;
      item += 1;
    } else if (wild !== -1) {
      part = wild + 1;
      item = ++retry;
    } else {
      return false;
    }
  }
  return pattern.slice(part).every(isWild);
}

const nameFits = (segment: Segment, name: string): boolean =>
  segment !== '**' && fits<Token, string>(segment, name, (token) => token === '*', (token, char) => token !== '*' && token(char));

/** Whether `rule` names `path`: relative to the folder of its `.gitignore`, as {@link bytesOf}, folded where the rule is. */
export function ruleMatches(rule: IgnoreRule, path: string, isFolder: boolean): boolean {
  if (rule.foldersOnly && !isFolder) {
    return false;
  }
  const names = path.split('/');
  if (rule.nameOnly) {
    return rule.segments[0] === '**' || nameFits(rule.segments[0], names[names.length - 1]);
  }
  // `docs/**` is what lies in docs, not docs itself.
  const segments = rule.segments.at(-1) === '**' ? [...rule.segments, ['*'] as const] : rule.segments;
  return fits<Segment, string>(segments, names, (segment) => segment === '**', nameFits);
}
