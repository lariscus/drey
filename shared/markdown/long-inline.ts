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
  getNodeType(name: string): number;
}

/** An open bracket that waits for its end; `side` 0: it can no longer become a link. */
interface Delimiter {
  readonly type: unknown;
  side: number;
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
  /** What stands before the findings at hand and still waits, in pieces; the last is taken back when a bracket finds no partner at hand. */
  private readonly shelf: (Element | Delimiter)[][] = [];
  /** How many pieces of the shelf hold no open link: a link that ends takes that from all brackets before it. */
  private closed = 0;
  private readonly link: number;

  constructor(grammar: MarkdownParser, private readonly text: string, private readonly offset: number) {
    const { inlineParsers, inlineNames } = grammar as unknown as OpenGrammar;
    this.link = (grammar as unknown as OpenGrammar).getNodeType('Link');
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
      if (cx.parts.length > AT_HAND) {
        this.setAside();
      }
    }
    cx.parts = [...this.shelf.flat(), ...cx.parts];
    return [...this.settled, ...cx.resolveMarkers(0)];
  }

  /** `]`: its partner is the last open bracket, which may stand on the shelf. */
  private close(pos: number): number {
    const { cx, shelf } = this;
    while (shelf.length > 0 && !cx.hasOpenLink) {
      cx.parts = [...shelf.pop()!, ...this.joined(cx.parts)];
    }
    this.closed = Math.min(this.closed, shelf.length);
    const to = this.ask(CLOSE_BRACKET, pos);
    const last = cx.parts[cx.parts.length - 1];
    if (to >= 0 && last && !isDelimiter(last) && last.type === this.link) {
      for (const part of shelf.slice(this.closed).flat()) {
        if (isDelimiter(part) && part.type === InlineContext.linkStart) {
          part.side = 0;
        }
      }
      this.closed = shelf.length;
    }
    return to;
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
      const to = this.close(pos);
      cx.text = this.text;
      return to;
    }
    return next === CLOSE_BRACKET ? this.close(pos) : this.ask(next, pos);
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
   * All before the first bracket that can still become a link is done; of what
   * is behind it only the end stays at hand, so that looking back stays short.
   */
  private setAside(): void {
    const { cx, shelf } = this;
    const parts = cx.parts.filter((part) => part !== null);
    const waiting = shelf.length > 0 ? 0 : parts.findIndex((part) => isDelimiter(part) && part.side !== 0);
    for (const part of waiting === -1 ? parts : parts.slice(0, waiting)) {
      if (!isDelimiter(part)) {
        this.settled.push(part);
      }
    }
    const kept = waiting === -1 ? [] : this.joined(parts.slice(waiting));
    if (kept.length > AT_HAND / 2) {
      shelf.push(kept.splice(0, kept.length - AT_HAND / 4));
    }
    cx.parts = kept;
  }

  /** The findings with neighbours put together between the brackets. */
  private joined(parts: readonly (Element | Delimiter | null)[]): (Element | Delimiter)[] {
    const kept: (Element | Delimiter)[] = [];
    let run: Element[] = [];
    const close = (): void => {
      if (run.length > 0) {
        kept.push(run.length === 1 ? run[0] : this.cx.elt('Paragraph', run[0].from, run[run.length - 1].to, run));
      }
      run = [];
    };
    for (const part of parts) {
      if (part === null) {
        continue;
      }
      if (isDelimiter(part)) {
        close();
        kept.push(part);
      } else {
        run.push(part);
      }
    }
    close();
    return kept;
  }
}

export function parseLongInline(grammar: MarkdownParser, text: string, offset: number): Element[] {
  return new LongInline(grammar, text, offset).read();
}
