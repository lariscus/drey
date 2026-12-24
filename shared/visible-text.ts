/**
 * Text of a file or a model as a question to the owner shows it. A control character, a mark that turns the reading
 * direction or a character without a shape makes a line look like another one, so each is written out (`\u202e`).
 * Joiners stay, for emoji and some scripts are made with them. Line breaks and tabs stay where the text is a block.
 */
const HIDDEN = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u061c\u180e\u200b\u200e\u200f\u2028-\u202e\u2060-\u206f\ufeff]|[\u{e0000}-\u{e007f}]/gu;

const written = (char: string): string => {
  const code = char.codePointAt(0)!;
  return code > 0xffff ? `\\u{${code.toString(16)}}` : `\\u${code.toString(16).padStart(4, '0')}`;
};

/** A text of several lines (a file, a script); its line ends read as `\n`. */
export const visibleText = (text: string): string => text.replace(/\r\n/g, '\n').replace(HIDDEN, written);

/** A name, a path or a sentence: one line, so a line break is written out too. */
export const visibleLine = (text: string): string => visibleText(text).replace(/\n/g, '\\n').replace(/\t/g, '\\t');

/** The arguments of a call as JSON, a line break inside a text shown as one, so that a long order can be read. Quotes stay escaped: no text can pass for a second argument. */
export const visibleArgs = (args: Readonly<Record<string, unknown>>): string =>
  visibleText(JSON.stringify(args, null, 2)).replace(/\\(.)/g, (pair, next: string) => (next === 'n' ? '\n    ' : pair));
