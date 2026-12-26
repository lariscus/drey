import { type Token, tokenOps } from '../word-ops';
import type { WordPiece } from './types';

/** Above this many pairs of tokens (after the equal ends) a text is not compared word by word. */
const WORD_TABLE_LIMIT = 6_000_000;

/** What stays whole in a comparison, because half of it means nothing: code, links, formatted runs, a line's own mark. */
const WHOLE = [
  String.raw`(?<=^|\n)[ \t]*(?:#{1,6}|[-*+]|\d{1,9}[.)])[ \t]+`,
  String.raw`\[[ xX]\](?=[ \t])`,
  String.raw`(?<!${'`'})(${'`'}+)(?!${'`'})[^\n]*?[^${'`'}\n]\1(?!${'`'})`,
  String.raw`!?\[\[[^\]\n]*\]\]`,
  String.raw`!?\[[^\]\n]*\]\([^)\n]*\)`,
  String.raw`\[\^[^\]\n]*\]`,
  String.raw`</?[a-zA-Z][^>\n]*>`,
  String.raw`https?://[^\s|)>]+`,
  String.raw`\$[^$\n]+\$`,
  String.raw`\*{1,3}(?=\S)[^*\n]*[^*\s]\*{1,3}`,
  String.raw`(?<![\p{L}\p{N}_])_{1,3}(?=\S)[^_\n]*[^_\s]_{1,3}(?![\p{L}\p{N}_])`,
  String.raw`~~[^~\n]+~~`,
  String.raw`==[^=\n]+==`,
  String.raw`\\[^\s\p{L}\p{N}]`,
].join('|');
const WORDS = String.raw`[\p{L}\p{N}_]+|\s+|[^\p{L}\p{N}_\s]`;
const PROSE = new RegExp(`${WHOLE}|${WORDS}`, 'gu');
const CODE = new RegExp(WORDS, 'gu');
const WORD = /[\p{L}\p{N}_]+/gu;
const WORDLIKE = /[\p{L}\p{N}_]/u;

function tokensOf(text: string, code: boolean): Token[] {
  return Array.from(text.matchAll(code ? CODE : PROSE), (m) => ({ text: m[0], at: m.index }));
}

function wordCount(text: string): number {
  return text.match(WORD)?.length ?? 0;
}

function weigh(token: Token): number {
  return WORDLIKE.test(token.text) ? 8 * wordCount(token.text) : token.text.trim() === '' ? 1 : 2;
}

/** The equal tokens at both ends, which need no table. */
function ends(a: readonly Token[], b: readonly Token[]): { head: number; tail: number } {
  const shorter = Math.min(a.length, b.length);
  let head = 0;
  while (head < shorter && a[head]!.text === b[head]!.text) {
    head++;
  }
  let tail = 0;
  while (tail < shorter - head && a[a.length - 1 - tail]!.text === b[b.length - 1 - tail]!.text) {
    tail++;
  }
  return { head, tail };
}

/** Collects the runs; what only spaces or punctuation part is one run ("a b" to "x y" is one change, not two). */
class Runs {
  private readonly runs: { same: boolean; removed: string; inserted: string }[] = [];
  private between = '';

  same(text: string): void {
    const last = this.runs.at(-1);
    if (last === undefined || last.same) {
      this.keep(text);
    } else if (WORDLIKE.test(text) || text.includes('\n')) {
      this.keep(this.between + text);
      this.between = '';
    } else {
      this.between += text;
    }
  }

  change(removed: string, inserted: string): void {
    const last = this.runs.at(-1);
    if (last === undefined || last.same) {
      this.runs.push({ same: false, removed, inserted });
      return;
    }
    last.removed += this.between + removed;
    last.inserted += this.between + inserted;
    this.between = '';
  }

  /** The runs as pieces, `offset` being where the text now starts. */
  pieces(offset: number): WordPiece[] {
    if (this.between !== '') {
      this.keep(this.between);
      this.between = '';
    }
    const out: WordPiece[] = [];
    let at = offset;
    const add = (kind: WordPiece['kind'], text: string): void => {
      if (text !== '') {
        const to = kind === 'removed' ? at : at + text.length;
        out.push({ kind, text, from: at, to });
        at = to;
      }
    };
    for (const run of this.runs) {
      if (run.same) {
        add('same', run.inserted);
      } else {
        add('removed', run.removed);
        add('inserted', run.inserted);
      }
    }
    return out;
  }

  private keep(text: string): void {
    const last = this.runs.at(-1);
    if (last?.same === true) {
      last.inserted += text;
    } else {
      this.runs.push({ same: true, removed: '', inserted: text });
    }
  }
}

/**
 * `before` to `now` word by word, or `null` when fewer than half of the words of `before` stay in their order (or a
 * side has no word, or the texts are too long to compare). `offset`: where `now` starts in its text.
 */
export function wordPieces(before: string, now: string, offset: number, code = false): WordPiece[] | null {
  const a = tokensOf(before, code);
  const b = tokensOf(now, code);
  const words = wordCount(before);
  const { head, tail } = ends(a, b);
  const midA = a.slice(head, a.length - tail);
  const midB = b.slice(head, b.length - tail);
  if (words === 0 || wordCount(now) === 0 || midA.length * midB.length > WORD_TABLE_LIMIT) {
    return null;
  }
  const runs = new Runs();
  let stay = 0;
  const same = (text: string): void => {
    runs.same(text);
    stay += wordCount(text);
  };
  a.slice(0, head).forEach((token) => same(token.text));
  for (const op of tokenOps(midA, midB, weigh)) {
    if (op.kind === 'same') {
      same(op.a.text);
    } else {
      runs.change(op.kind === 'del' ? op.a.text : '', op.kind === 'add' ? op.b.text : '');
    }
  }
  a.slice(a.length - tail).forEach((token) => same(token.text));
  return stay * 2 >= words ? runs.pieces(offset) : null;
}

/** Up to this many characters on both sides a table cell is short: struck out and new after it still read at a glance. */
export const SHORT_CELL_CHARS = 24;

/**
 * A short cell with other words: the old text and the new one after it, in the line ("~~2~~ 3"), where two boxes would
 * be larger than what they say. `null` when a side is empty, longer than {@link SHORT_CELL_CHARS} or broken into lines.
 */
export function shortCellPieces(before: string, now: string, offset: number): WordPiece[] | null {
  const short = (text: string): boolean => text !== '' && text.length <= SHORT_CELL_CHARS && !/<br\s*\/?>/i.test(text);
  if (!short(before) || !short(now)) {
    return null;
  }
  return [
    { kind: 'removed', text: before, from: offset, to: offset },
    { kind: 'inserted', text: now, from: offset, to: offset + now.length },
  ];
}

/** How alike two texts are by the words they share, whatever their order: 0 to 1. Keeps what it has counted. */
export class Likeness {
  private readonly ids = new Map<string, number>();
  private readonly bags = new Map<string, Int32Array>();

  of(a: string, b: string): number {
    if (a === b) {
      return 1;
    }
    const x = this.bag(a);
    const y = this.bag(b);
    if (x.length === 0 || y.length === 0) {
      return 0;
    }
    let i = 0;
    let j = 0;
    let shared = 0;
    while (i < x.length && j < y.length) {
      const by = x[i]! - y[j]!;
      if (by === 0) {
        shared++;
      }
      if (by <= 0) {
        i++;
      }
      if (by >= 0) {
        j++;
      }
    }
    return (2 * shared) / (x.length + y.length);
  }

  private bag(text: string): Int32Array {
    let bag = this.bags.get(text);
    if (bag === undefined) {
      const words = text.match(WORD) ?? [];
      bag = Int32Array.from(words, (word) => {
        const id = this.ids.get(word) ?? this.ids.size;
        this.ids.set(word, id);
        return id;
      }).sort();
      this.bags.set(text, bag);
    }
    return bag;
  }
}
