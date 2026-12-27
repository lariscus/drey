/**
 * An answer's Markdown as the pieces a voice says one after the other. It is asked again with every new word of the
 * answer; a piece it gave once stays where it is, so the caller only takes the ones that are new.
 */
import { inlineWords } from './inline-words';
import { forGermanVoice } from './respell';
import { sentencesOf } from './sentences';
import { wordsIn, type SpokenLanguage, type SpokenWords } from './spoken-words';

export interface SpokenPiece {
  readonly text: string;
  /** The silence that is heard after it, ms. */
  readonly pause: number;
}

const PAUSE = { sentence: 150, item: 220, paragraph: 300, heading: 350 } as const;

const FENCE = /^\s*(?:>\s*)*(`{3,}|~{3,})/;
const HEADING = /^\s{0,3}#{1,6}\s+/;
const ITEM = /^\s*(?:[-*+]|(\d{1,3})[.)])\s+(?:\[[ xX]\]\s+)?/;
const QUOTE = /^\s*(?:>\s?)+(?:\[![\w-]+\][+-]?\s*)?/;
const RULE = /^\s*(?:[-*_=]\s*){3,}$/;
/** A last line that does not yet say what it will be. */
const UNDECIDED = /^[\s\-*+#>\d|`~$<=_.)[\]]*$/;

class SpokenAnswer {
  readonly pieces: SpokenPiece[] = [];
  private open: { text: string; pause: number } | null = null;
  private fence: string | null = null;
  private codeTold = false;
  private table: string[] = [];

  constructor(private readonly words: SpokenWords) {}

  line(line: string): void {
    if (this.fence !== null) {
      this.fence = line.trim().startsWith(this.fence) ? null : this.fence;
      return;
    }
    if (/^\s*\|/.test(line)) {
      this.close();
      this.table.push(line);
      return;
    }
    this.closeTable();
    const fence = FENCE.exec(line)?.[1] ?? (/^\s*\$\$/.test(line) && !/\$\$.*\$\$/.test(line) ? '$$' : undefined);
    if (fence !== undefined) {
      this.close();
      this.fence = fence;
      if (!this.codeTold && fence !== '$$') {
        this.codeTold = true;
        this.pieces.push({ text: this.words.code, pause: PAUSE.paragraph });
      }
    } else if (line.trim() === '' || RULE.test(line)) {
      this.close();
    } else {
      this.text(line);
    }
  }

  close(): void {
    const { open } = this;
    this.open = null;
    if (open === null) {
      return;
    }
    const { whole, rest } = sentencesOf(open.text);
    const said = [...whole, rest].map((one) => inlineWords(one, this.words)).filter((one) => one !== '');
    said.forEach((text, index) => {
      const last = index === said.length - 1;
      this.pieces.push({ text: /[.!?…:;,]$/.test(text) ? text : `${text}.`, pause: last ? open.pause : PAUSE.sentence });
    });
  }

  closeTable(): void {
    const rows = this.table.map((row) => row.trim().replace(/^\||\|$/g, '').split('|'));
    this.table = [];
    if (rows.length === 0) {
      return;
    }
    const body = rows.slice(1).filter((cells) => !cells.every((cell) => /^\s*:?-+:?\s*$/.test(cell)));
    const columns = rows[0]!.map((cell) => inlineWords(cell, this.words)).filter((cell) => cell !== '');
    this.pieces.push({ text: this.words.table(columns.join(', '), body.length), pause: PAUSE.paragraph });
  }

  /** What is finished of the block that is still written. */
  finished(): void {
    for (const sentence of this.open === null ? [] : sentencesOf(this.open.text).whole) {
      const text = inlineWords(sentence, this.words);
      if (text !== '') {
        this.pieces.push({ text, pause: PAUSE.sentence });
      }
    }
  }

  private text(raw: string): void {
    const line = raw.replace(QUOTE, '');
    const item = ITEM.exec(line);
    if (HEADING.test(line)) {
      this.close();
      this.open = { text: line.replace(HEADING, '').replace(/\s#+\s*$/, ''), pause: PAUSE.heading };
      this.close();
    } else if (item !== null) {
      this.close();
      this.open = { text: `${item[1] === undefined ? '' : `${item[1]}: `}${line.slice(item[0].length)}`, pause: PAUSE.item };
    } else if (this.open === null) {
      this.open = { text: line.trim(), pause: PAUSE.paragraph };
    } else {
      this.open.text += ` ${line.trim()}`;
    }
  }
}

/**
 * `done`: the answer is complete, so its last words count without anything behind them. `language` chooses the words put
 * in, and how English words are written for a German voice; where the pieces end does not depend on it.
 */
export function spokenPieces(markdown: string, done: boolean, language: SpokenLanguage): readonly SpokenPiece[] {
  const text = markdown.replace(/\r\n?/g, '\n').replace(/<!--[\s\S]*?(?:-->|$)/g, '');
  const pieces = piecesOf(text, done, wordsIn(language));
  return language === 'de' ? pieces.map((piece) => ({ ...piece, text: forGermanVoice(piece.text) })) : pieces;
}

function piecesOf(text: string, done: boolean, words: SpokenWords): readonly SpokenPiece[] {
  const answer = new SpokenAnswer(words);
  const lines = text.split('\n');
  const last = lines.pop()!;
  lines.forEach((line) => answer.line(line));
  if (done) {
    answer.line(last);
    answer.close();
    answer.closeTable();
    return answer.pieces;
  }
  if (!UNDECIDED.test(last) && !HEADING.test(last)) {
    answer.line(last);
  }
  answer.finished();
  return answer.pieces;
}
