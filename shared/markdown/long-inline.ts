/**
 * Reads the inline text of a long paragraph with a grammar's own parsers, in
 * time that grows with its length. The library's loop looks back over all it
 * found, and ahead to the end of the text, at each bracket; a paragraph of a
 * megabyte then takes minutes.
 *
 * The text is never cut, so code, a comment, a formula or a link is read whole
 * wherever it stands. Instead, what no later bracket can reach is set aside as
 * the loop goes, and a parser that would search to the end in vain is not
 * asked. The parsers answer as they would in the library's loop
 * (`libs/markdown-surface/src/link-parity.spec.ts` compares both).
 */
import { InlineContext, type Element, type MarkdownParser } from '@lezer/markdown';
import { Ahead } from './inline-ahead';

/** The parts of the library that its loop uses and its types leave out. */
interface OpenGrammar {
  readonly inlineParsers: readonly (((cx: InlineContext, next: number, pos: number) => number) | null | undefined)[];
  readonly inlineNames: readonly string[];
}

/** An open bracket that waits for its end; `side` 0: it can no longer become a link. */
interface Delimiter {
  readonly side: number;
}

interface OpenContext {
  text: string;
  parts: (Element | Delimiter | null)[];
  resolveMarkers(from: number): Element[];
}

const Context = InlineContext as unknown as new (parser: MarkdownParser, text: string, offset: number) => InlineContext & OpenContext;

const BACKTICK = 96;
const LT = 60;
const OPEN_PAREN = 40;
const OPEN_BRACKET = 91;
const CLOSE_BRACKET = 93;

/** How many findings are kept at hand before the settled ones are set aside. */
const AT_HAND = 256;

const isDelimiter = (part: Element | Delimiter): part is Delimiter => 'side' in part;

class LongInline {
  private readonly cx: InlineContext & OpenContext;
  private readonly ahead: Ahead;
  private readonly parsers: OpenGrammar['inlineParsers'];
  private readonly withoutSpans: OpenGrammar['inlineParsers'];
  private readonly settled: Element[] = [];
  private limit = AT_HAND;

  constructor(grammar: MarkdownParser, private readonly text: string, private readonly offset: number) {
    const { inlineParsers, inlineNames } = grammar as unknown as OpenGrammar;
    this.cx = new Context(grammar, text, offset);
    this.ahead = new Ahead(text);
    this.withoutSpans = inlineParsers.filter((_, index) => !inlineNames[index].startsWith('DreySpan'));
    this.parsers = text.includes(']{') ? inlineParsers : this.withoutSpans;
  }

  read(): Element[] {
    const { cx } = this;
    let pos = this.offset;
    while (pos < cx.end) {
      const to = this.step(pos);
      pos = to >= 0 ? to : pos + 1;
      if (cx.parts.length > (this.waits() ? this.limit : AT_HAND)) {
        this.setAside();
      }
    }
    return [...this.settled, ...cx.resolveMarkers(0)];
  }

  /** Whether the first finding is a bracket that can still become a link. If not (a link ends all open ones before it), some are done. */
  private waits(): boolean {
    const first = this.cx.parts[0];
    return first !== null && first !== undefined && isDelimiter(first) && first.side !== 0;
  }

  private step(pos: number): number {
    const { cx, ahead } = this;
    const at = pos - this.offset;
    const next = this.text.charCodeAt(at);
    if ((next === LT && !ahead.mayCloseTag(at)) || (next === BACKTICK && !ahead.mayCloseCode(at))) {
      return -1;
    }
    if (next === OPEN_BRACKET && this.parsers !== this.withoutSpans && !ahead.mayOpenSpan(at)) {
      return this.ask(next, pos, this.withoutSpans);
    }
    if (next === CLOSE_BRACKET && this.text.charCodeAt(at + 1) === OPEN_PAREN && !ahead.mayCloseTarget(at + 1)) {
      // The bracket still ends a link by name; its target would be searched to the end of the text.
      cx.text = this.text.slice(0, at + 2);
      const to = this.ask(next, pos);
      cx.text = this.text;
      return to;
    }
    return this.ask(next, pos);
  }

  private ask(next: number, pos: number, parsers = this.parsers): number {
    for (const parser of parsers) {
      const to = parser?.(this.cx, next, pos) ?? -1;
      if (to >= 0) {
        return to;
      }
    }
    return -1;
  }

  /**
   * All before the first bracket that can still become a link is done; behind
   * it, neighbours are put together, so that looking back stays short.
   */
  private setAside(): void {
    const { cx } = this;
    const parts = cx.parts.filter((part) => part !== null);
    const waiting = parts.findIndex((part) => isDelimiter(part) && part.side !== 0);
    const done = waiting === -1 ? parts : parts.slice(0, waiting);
    for (const part of done) {
      if (!isDelimiter(part)) {
        this.settled.push(part);
      }
    }
    const kept: (Element | Delimiter)[] = [];
    let run: Element[] = [];
    const close = (): void => {
      if (run.length > 0) {
        kept.push(run.length === 1 ? run[0] : cx.elt('Paragraph', run[0].from, run[run.length - 1].to, run));
      }
      run = [];
    };
    for (const part of waiting === -1 ? [] : parts.slice(waiting)) {
      if (isDelimiter(part)) {
        close();
        kept.push(part);
      } else {
        run.push(part);
      }
    }
    close();
    cx.parts = kept;
    this.limit = Math.max(AT_HAND, 2 * kept.length);
  }
}

export function parseLongInline(grammar: MarkdownParser, text: string, offset: number): Element[] {
  return new LongInline(grammar, text, offset).read();
}
