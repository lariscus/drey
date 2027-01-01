/**
 * Text of a file or a model as a question to the owner shows it. A control character, a mark that turns the reading
 * direction or a character without a shape makes a line look like another one, so each is written out (`\u202e`).
 * They stay where an emoji or a script is made with them. Line breaks and tabs stay where the text is a block.
 */
/** An emoji with its variation, skin tone and joints, a keycap, the flags of England, Scotland and Wales. */
const EMOJI = String.raw`\p{Extended_Pictographic}[\ufe0e\ufe0f]?\p{Emoji_Modifier}?(?:\u200d\p{Extended_Pictographic}\ufe0f?\p{Emoji_Modifier}?)*`;
const KEYCAP = String.raw`[0-9#*]\ufe0f\u20e3`;
const FLAG = String.raw`\u{1f3f4}\u{e0067}\u{e0062}(?:\u{e0065}\u{e006e}\u{e0067}|\u{e0073}\u{e0063}\u{e0074}|\u{e0077}\u{e006c}\u{e0073})\u{e007f}`;
/** One joiner behind a letter of a script that writes with them. */
const SCRIPTS = ['Arabic', 'Syriac', 'Mongolian', 'Devanagari', 'Bengali', 'Gurmukhi', 'Gujarati', 'Oriya', 'Tamil', 'Telugu', 'Kannada', 'Malayalam', 'Sinhala', 'Khmer', 'Myanmar', 'Tibetan'];
const JOINER = String.raw`(?<=[${SCRIPTS.map((name) => String.raw`\p{Script=${name}}`).join('')}])[\u200c\u200d]`;
const SIGN = String.raw`[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u2028\u2029\ufff9-\ufffb\p{Default_Ignorable_Code_Point}]`;
const SIGNS = new RegExp(`(${[FLAG, EMOJI, KEYCAP, JOINER].join('|')})|${SIGN}`, 'gu');

const written = (char: string): string => {
  const code = char.codePointAt(0)!;
  return code > 0xffff ? `\\u{${code.toString(16)}}` : `\\u${code.toString(16).padStart(4, '0')}`;
};

/** A text of several lines (a file, a script); its line ends read as `\n`. */
export const visibleText = (text: string): string => text.replace(/\r\n/g, '\n').replace(SIGNS, (sign, kept?: string) => kept ?? written(sign));

/** A name, a path or a sentence: one line, so a line break is written out too. */
export const visibleLine = (text: string): string => visibleText(text).replace(/\n/g, '\\n').replace(/\t/g, '\\t');

/** Whether a name holds a sign that no view shows, or one that turns what stands around it. */
export const hidesSigns = (name: string): boolean => visibleLine(name) !== name;

/** The arguments of a call as JSON, a line break inside a text shown as one, so that a long order can be read. Quotes stay escaped: no text can pass for a second argument. */
export const visibleArgs = (args: Readonly<Record<string, unknown>>): string =>
  visibleText(JSON.stringify(args, null, 2)).replace(/\\(.)/g, (pair, next: string) => (next === 'n' ? '\n    ' : pair));
