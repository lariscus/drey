/**
 * What of the words in the composer the owner typed or dictated himself, and what he pasted, dropped in or took from the `/` menu. The field
 * sees each change; words that leave it (a draft, the queue, a message given back) are known again by their text. Only
 * in memory: a draft from before the start is known to nobody and counts as pasted.
 */
import type { ViewUpdate } from '@codemirror/view';

/** The user event of text the program puts into the field. */
export const PUT = 'put';
/** The user event of the text of a prompt or a skill from the `/` menu. */
export const INSERTED = 'input.insert';
/** How text comes in that he did not type; taken back, nobody knows what it was. */
const FOREIGN = ['input.paste', 'input.drop', 'move.drop', INSERTED, 'undo', 'redo'];
/** Stands for a passage he did not type (`TurnRequest.typed`). */
const PASTED = '\uFFFC';
const WORD = /[\p{L}\p{N}]/u;

interface Span {
  readonly from: number;
  readonly to: number;
}

const inWord = (text: string, at: number): boolean => WORD.test(text[at - 1] ?? '') && WORD.test(text[at] ?? '');

/** `text` without the `spans`, in pieces. */
function outside(text: string, spans: readonly Span[]): readonly string[] {
  let at = 0;
  const pieces = [...spans].sort((a, b) => a.from - b.from).map(({ from, to }) => {
    const piece = text.slice(at, Math.max(at, from));
    at = Math.max(at, to);
    return piece;
  });
  return [...pieces, text.slice(at)];
}

/** The passages he typed, of every field and draft of this window. */
export class TypedWords {
  private readonly passages = new Set<string>();

  add(passage: string): void {
    if (passage.trim() !== '') {
      this.passages.add(passage.trim());
    }
  }

  /** What of `text` stands in no passage of his. */
  foreignIn(text: string): readonly Span[] {
    const his = new Array<boolean>(text.length).fill(false);
    for (const passage of this.passages) {
      for (let at = text.indexOf(passage); at >= 0; at = text.indexOf(passage, at + 1)) {
        if (!inWord(text, at) && !inWord(text, at + passage.length)) {
          his.fill(true, at, at + passage.length);
        }
      }
    }
    const spans: Span[] = [];
    for (let from = his.indexOf(false); from >= 0; ) {
      const end = his.indexOf(true, from);
      const to = end < 0 ? text.length : end;
      const [lead, rest] = [/^\s*/.exec(text.slice(from, to))![0].length, text.slice(from, to).trim()];
      if (rest !== '') {
        spans.push({ from: from + lead, to: from + lead + rest.length });
      }
      from = end < 0 ? -1 : his.indexOf(false, end);
    }
    return spans;
  }

  /** `text` as a message carries it: `true` = all his, else each other passage as {@link PASTED}. */
  of(text: string): true | string {
    const foreign = this.foreignIn(text);
    return foreign.length === 0 ? true : outside(text, foreign).join(PASTED);
  }
}

/** Follows one field. */
export class FieldWords {
  private foreign: readonly Span[] = [];

  constructor(private readonly words: TypedWords) {}

  follow({ transactions }: Pick<ViewUpdate, 'transactions'>): void {
    for (const one of transactions.filter(({ docChanged }) => docChanged)) {
      if (one.isUserEvent(PUT)) {
        this.keep(one.startState.doc.toString());
        this.foreign = this.words.foreignIn(one.newDoc.toString());
        continue;
      }
      const spans = this.foreign.map(({ from, to }) => ({ from: one.changes.mapPos(from, 1), to: one.changes.mapPos(to, -1) }));
      if (FOREIGN.some((event) => one.isUserEvent(event))) {
        one.changes.iterChanges((_fromA, _toA, from, to) => spans.push({ from, to }));
      }
      this.foreign = spans.filter(({ from, to }) => from < to);
    }
  }

  /** The words leave the field. */
  keep(text: string): void {
    outside(text, this.foreign).forEach((passage) => this.words.add(passage));
  }
}
