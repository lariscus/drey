/** The text of a paragraph in pieces that look alike, and how they are written as Markdown. */

/** A piece of text with what Word says of it. */
export interface Piece {
  readonly text: string;
  readonly bold?: boolean;
  readonly italic?: boolean;
  readonly struck?: boolean;
  /** `inserted by Anna`, `deleted by Anna`, `hidden text`. */
  readonly mark?: string;
  readonly link?: string;
  /** Written by Drey: it is neither marked nor changed. */
  readonly ours?: true;
}

/** Words of the document that look like the marks Drey sets get a sign in front, so that none passes for Drey's. */
const LIKE_OURS = /\[(?=(?:comment|inserted|deleted|moved|hidden text|text box|picture|chart|embedded|row)\b)/gi;

/** Words of a name or an alternative text, on one line and without what ends a mark of Drey's. */
export const oneLine = (text: string): string => text.replace(/[\p{Cc}\p{Cf}\s[\]]+/gu, ' ').trim();

/** Neighbours for which `key` says the same, together. */
function runs(pieces: readonly Piece[], key: (piece: Piece) => string): Piece[][] {
  const out: Piece[][] = [];
  let last: string | null = null;
  for (const piece of pieces) {
    const now = key(piece);
    if (now === last) {
      out.at(-1)!.push(piece);
    } else {
      out.push([piece]);
      last = now;
    }
  }
  return out;
}

/** The signs stand at the words: Markdown knows none beside a space. */
function signed(text: string, sign: string): string {
  const [, before, inner, after] = /^(\s*)([^]*?)(\s*)$/.exec(text)!;
  return inner === '' || sign === '' ? text : `${before}${sign}${inner}${[...sign].reverse().join('')}${after}`;
}

const looked = (pieces: readonly Piece[]): string =>
  runs(pieces, ({ bold, italic, struck, ours }) => `${bold}${italic}${struck}${ours}`)
    .map((same) => {
      const text = same.map((piece) => (piece.ours === true ? piece.text : piece.text.replace(LIKE_OURS, '\\['))).join('');
      const { bold, italic, struck } = same[0]!;
      return signed(text, `${struck === true ? '~~' : ''}${bold === true ? '**' : ''}${italic === true ? '*' : ''}`);
    })
    .join('');

function linked(pieces: readonly Piece[]): string {
  return runs(pieces, ({ link }) => link ?? '')
    .map((same) => {
      const { link } = same[0]!;
      const text = looked(same);
      return link === undefined || text.trim() === '' || text === link ? text : `[${text}](${link})`;
    })
    .join('');
}

/** `changed` hears of each passage that is marked as inserted, deleted or moved. */
export function markdownOf(pieces: readonly Piece[], changed: () => void): string {
  return runs(pieces, ({ mark }) => mark ?? '')
    .map((same) => {
      const { mark } = same[0]!;
      const text = linked(same);
      if (mark === undefined || text === '') {
        return text;
      }
      if (mark !== HIDDEN) {
        changed();
      }
      return `[${mark}: ${text}]`;
    })
    .join('');
}

export const HIDDEN = 'hidden text';
