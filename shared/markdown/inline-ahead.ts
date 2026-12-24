/**
 * What stands further on in a long inline text, so that `long-inline.ts` asks
 * no parser that would search to the end in vain. Every answer is "no" only
 * when the parser would find nothing. Asked for growing positions: what one
 * question found is kept for the next.
 */
const OPEN_PAREN = 40;
const CLOSE_PAREN = 41;
const BACKSLASH = 92;
const LT = 60;

/** `<scheme:`, whose address ends at the next space or `>`. */
const ADDRESS = /<[a-z][-\w+.]+:/iy;
const ADDRESS_STOP = /[\s>]/g;
/** `<?` can also begin a mail address. */
const MAIL = /<[^\s<>@]*@/y;

const isSpace = (code: number): boolean => code === 32 || code === 9 || code === 10 || code === 13;

const matchesAt = (pattern: RegExp, text: string, at: number): boolean => {
  pattern.lastIndex = at;
  return pattern.test(text);
};

/** For every position the end of a target without `<...>` that begins there: a space, or a parenthesis it did not open. */
function urlEndsOf(text: string): Int32Array {
  const { length } = text;
  const ends = new Int32Array(length + 2).fill(length);
  for (let at = length - 1; at >= 0; at--) {
    const code = text.charCodeAt(at);
    if (isSpace(code) || code === CLOSE_PAREN) {
      ends[at] = at;
    } else if (code === OPEN_PAREN) {
      const inner = ends[at + 1];
      ends[at] = text.charCodeAt(inner) === CLOSE_PAREN ? ends[inner + 1] : inner;
    } else {
      const escapes = code === BACKSLASH && !isSpace(text.charCodeAt(at + 1));
      ends[at] = ends[at + (escapes ? 2 : 1)];
    }
  }
  return ends;
}

/** The brackets whose partner on the same line is followed by `{`; an escaped line end does not end the line. */
export function spanStartsOf(text: string): ReadonlySet<number> {
  const starts = new Set<number>();
  let open: number[] = [];
  for (const { 0: char, index } of text.matchAll(/\\[^]|[[\]\n]/g)) {
    if (char === '[') {
      open.push(index);
    } else if (char === ']') {
      const start = open.pop();
      if (start !== undefined && text[index + 1] === '{') {
        starts.add(start);
      }
    } else if (char === '\n') {
      open = [];
    }
  }
  return starts;
}

/** Where each length of a run of backticks stands last. */
function lastRunsOf(text: string): ReadonlyMap<number, number> {
  return new Map([...text.matchAll(/`+/g)].map(({ 0: run, index }) => [run.length, index]));
}

interface TitleEnd {
  /** The closing quote, or the end of the text. */
  readonly at: number;
  /** Whether the link ends behind it. */
  readonly closes: boolean;
}

export class Ahead {
  private readonly lastTagEnd: number;
  private readonly lastInstructionEnd: number;
  private readonly lastDataEnd: number;
  private readonly titles = new Map<string, TitleEnd>();
  private addressStop = -1;
  private urlEnds: Int32Array | null = null;
  private spanStarts: ReadonlySet<number> | null = null;
  private lastRuns: ReadonlyMap<number, number> | null = null;

  constructor(private readonly text: string) {
    this.lastTagEnd = text.lastIndexOf('>');
    this.lastInstructionEnd = text.lastIndexOf('?>');
    this.lastDataEnd = text.lastIndexOf(']]>');
  }

  /** Whether the `<` at `at` may begin a tag, a comment or an address. */
  mayCloseTag(at: number): boolean {
    if (at > this.lastTagEnd) {
      return false;
    }
    if (this.text.startsWith('<?', at)) {
      return at < this.lastInstructionEnd || matchesAt(MAIL, this.text, at);
    }
    if (this.text.startsWith('<![CDATA[', at)) {
      return at < this.lastDataEnd;
    }
    return !matchesAt(ADDRESS, this.text, at) || this.text[this.addressEnd(ADDRESS.lastIndex)] === '>';
  }

  /** Whether a run of backticks begins at `at` and has another of its length behind it. */
  mayCloseCode(at: number): boolean {
    if (this.text[at - 1] === '`') {
      return false;
    }
    this.lastRuns ??= lastRunsOf(this.text);
    let end = at + 1;
    while (this.text[end] === '`') {
      end++;
    }
    return (this.lastRuns.get(end - at) ?? -1) > at;
  }

  /** Whether the `[` at `at` may begin a coloured span. */
  mayOpenSpan(at: number): boolean {
    this.spanStarts ??= spanStartsOf(this.text);
    return this.spanStarts.has(at);
  }

  /** Whether what follows the parenthesis at `at` may be a target, with or without a title, up to a closing one. */
  mayCloseTarget(at: number): boolean {
    const from = this.skipSpace(at + 1);
    if (this.text.charCodeAt(from) === LT) {
      return true;
    }
    this.urlEnds ??= urlEndsOf(this.text);
    const end = this.urlEnds[from];
    const next = this.skipSpace(end);
    const char = this.text[next];
    return char === ')' || (next > end && (char === '"' || char === "'" || char === '(') && this.titleCloses(char, next));
  }

  private titleCloses(quote: string, at: number): boolean {
    let end = this.titles.get(quote);
    if (end === undefined || end.at <= at) {
      const close = quote === '(' ? ')' : quote;
      let to = at + 1;
      while (to < this.text.length && this.text[to] !== close) {
        to += this.text.charCodeAt(to) === BACKSLASH ? 2 : 1;
      }
      end = { at: to, closes: this.text[this.skipSpace(to + 1)] === ')' };
      this.titles.set(quote, end);
    }
    return end.closes;
  }

  private addressEnd(at: number): number {
    if (this.addressStop < at) {
      ADDRESS_STOP.lastIndex = at;
      this.addressStop = ADDRESS_STOP.exec(this.text)?.index ?? this.text.length;
    }
    return this.addressStop;
  }

  private skipSpace(at: number): number {
    let to = at;
    while (isSpace(this.text.charCodeAt(to))) {
      to++;
    }
    return to;
  }
}
