/** Where the words of one dictation stand in a text. They grow at its end; what the user wrote around them stays. */
export interface TextChange {
  readonly from: number;
  readonly to: number;
  readonly insert: string;
}

const GAP = /\s/;
const WORD = /[\p{L}\p{N}]/u;

export class DictatedRange {
  private to: number;
  private written = '';
  /** A space before the first word, where another one stands there. */
  private lead: string | null = null;
  /** The user took the words away: the rest of them does not come either. */
  private gone = false;

  constructor(private from: number) {
    this.to = from;
  }

  get end(): number {
    return this.to;
  }

  /** The user changed the text around or inside the words. */
  follow(place: (at: number) => number): void {
    this.from = place(this.from);
    this.to = Math.max(this.from, place(this.to));
    this.gone ||= this.written !== '' && this.from === this.to;
  }

  /** What has to change in `text` so that it holds these words; null = nothing. */
  hold(text: string, words: string): TextChange | null {
    if (words === '' || this.gone) {
      return null;
    }
    this.from = Math.min(this.from, text.length);
    this.to = Math.min(this.to, text.length);
    this.lead ??= this.from > 0 && !GAP.test(text[this.from - 1]!) ? ' ' : '';
    const wanted = this.lead + words;
    if (wanted === this.written) {
      return null;
    }
    const whole = !wanted.startsWith(this.written) && text.slice(this.from, this.to) === this.written;
    const more = wanted.slice(commonLength(wanted, this.written));
    const change = { from: whole ? this.from : this.to, to: this.to, insert: whole ? wanted : text.slice(this.from, this.to).endsWith(lastWord(this.written)) ? more : fromNextWord(more) };
    this.written = wanted;
    this.to = change.from + change.insert.length;
    return change;
  }

  /** The space the last word needs before a word that already stood there. */
  close(text: string): TextChange | null {
    return this.written !== '' && !this.gone && WORD.test(text[this.to] ?? '') ? { from: this.to, to: this.to, insert: ' ' } : null;
  }
}

const lastWord = (text: string): string => /\S*$/.exec(text)![0];
/** Without the rest of a word whose beginning is no longer there. */
const fromNextWord = (text: string): string => text.replace(/^\S+/, '');

function commonLength(a: string, b: string): number {
  let length = 0;
  while (length < b.length && a[length] === b[length]) {
    length += 1;
  }
  return length;
}

export const changed = (text: string, { from, to, insert }: TextChange): string => text.slice(0, from) + insert + text.slice(to);
