/**
 * A number as a cell shows it, by the notation Excel keeps its formats in (`#,##0.00 €`, `dd.mm.yyyy`). Two things are
 * told plainer than on screen, because they would be read wrong: no signs between thousands, and a date that begins
 * with the day or the month and has slashes stands as `2026-12-31`.
 */
import { shownDate } from './date-format';

/** The formats a file names by number alone. */
const BUILT_IN: Readonly<Record<number, string>> = {
  1: '0', 2: '0.00', 3: '#,##0', 4: '#,##0.00', 9: '0%', 10: '0.00%', 11: '0.00E+00', 14: 'yyyy-mm-dd', 15: 'd-mmm-yy', 16: 'd-mmm', 17: 'mmm-yy',
  18: 'h:mm AM/PM', 19: 'h:mm:ss AM/PM', 20: 'h:mm', 21: 'h:mm:ss', 22: 'yyyy-mm-dd h:mm', 37: '#,##0;(#,##0)', 38: '#,##0;(#,##0)', 39: '#,##0.00;(#,##0.00)', 40: '#,##0.00;(#,##0.00)',
  45: 'mm:ss', 46: '[h]:mm:ss', 47: 'mm:ss.0', 48: '##0.0E+0',
};

export const builtInFormat = (id: number): string => BUILT_IN[id] ?? 'General';

/** A piece of a format: words as they are, or signs that stand for the number. */
export interface FormatPiece {
  readonly text: string;
  readonly words: boolean;
}

/** One of the up to four parts of a format, taken apart; `condition`: the numbers it is for. */
interface Section {
  readonly pieces: readonly FormatPiece[];
  readonly condition?: (value: number) => boolean;
}

const PIECE = /"([^"]*)"|\\(.)|_.|\*.|\[([^\]]*)\]|(AM\/PM|A\/P)|([^"\\_*[])/giy;
const CONDITION = /^(<=|>=|<>|<|>|=)\s*(-?[\d.]+)$/;
const COMPARE: Readonly<Record<string, (a: number, b: number) => boolean>> = { '<': (a, b) => a < b, '>': (a, b) => a > b, '<=': (a, b) => a <= b, '>=': (a, b) => a >= b, '=': (a, b) => a === b, '<>': (a, b) => a !== b };

function bracket(inner: string): { readonly piece?: FormatPiece; readonly condition?: Section['condition'] } {
  const compared = CONDITION.exec(inner);
  if (compared !== null) {
    return { condition: (value) => COMPARE[compared[1]!]!(value, Number(compared[2])) };
  }
  if (/^(h+|m+|s+)$/i.test(inner)) {
    return { piece: { text: `[${inner.toLowerCase()}]`, words: false } };
  }
  // `[$€-407]`: a currency with its country; colours say nothing.
  return inner.startsWith('$') ? { piece: { text: inner.slice(1).split('-')[0]!, words: true } } : {};
}

/** A format taken apart; null: it is none. */
export function sectionsOf(format: string): readonly Section[] | null {
  const sections: { pieces: FormatPiece[]; condition?: Section['condition'] }[] = [{ pieces: [] }];
  PIECE.lastIndex = 0;
  while (PIECE.lastIndex < format.length) {
    const found = PIECE.exec(format);
    if (found === null) {
      return null;
    }
    const [, quoted, escaped, inner, half, sign] = found;
    const now = sections.at(-1)!;
    if (sign === ';') {
      sections.push({ pieces: [] });
    } else if (inner !== undefined) {
      const { piece, condition } = bracket(inner);
      now.pieces.push(...(piece === undefined ? [] : [piece]));
      now.condition = condition ?? now.condition;
    } else if (quoted !== undefined || escaped !== undefined) {
      now.pieces.push({ text: quoted ?? escaped!, words: true });
    } else if (half !== undefined || sign !== undefined) {
      now.pieces.push({ text: half ?? sign!, words: false });
    }
  }
  return sections;
}

/** At most the 15 digits Excel keeps. */
const general = (value: number): string => String(Number(value.toPrecision(15)));

function rounded(value: number, places: number): string {
  const text = String(Number(value.toPrecision(15)));
  // Halves go away from zero, as on screen; `toFixed` alone would round what the computer keeps of 1.005.
  return text.includes('e') ? value.toFixed(places) : Number(`${Math.round(Number(`${text}e${places}`))}e-${places}`).toFixed(places);
}

const DIGIT = /[0#?]/;
const count = (text: string, sign: RegExp): number => (text.match(sign) ?? []).length;

/** The digits of `text` put at the places of the format; those left over stand at the first place. */
function filled(pieces: readonly FormatPiece[], text: string): string {
  let left = text;
  const places = pieces.filter(({ words, text: sign }) => !words && DIGIT.test(sign)).length;
  let seen = 0;
  const out: string[] = [];
  for (const piece of [...pieces].reverse()) {
    if (piece.words || !DIGIT.test(piece.text)) {
      out.push(piece.words || piece.text !== ',' ? piece.text : '');
      continue;
    }
    seen += 1;
    const taken = seen === places ? left : left.slice(-1);
    left = seen === places ? '' : left.slice(0, -1);
    out.push(taken !== '' ? taken : piece.text === '0' ? '0' : '');
  }
  return out.reverse().join('');
}

function decimals(pieces: readonly FormatPiece[], digits: string): string {
  let at = 0;
  const signs = pieces.filter(({ words, text }) => !words && DIGIT.test(text));
  const needed = Math.max(signs.map(({ text }) => text).lastIndexOf('0') + 1, digits.replace(/0+$/, '').length);
  return pieces.map((piece) => {
    if (piece.words || !DIGIT.test(piece.text)) {
      return !piece.words && piece.text === ',' ? '' : piece.text;
    }
    at += 1;
    return at <= needed ? (digits[at - 1] ?? '') : '';
  }).join('');
}

function scientific(value: number, signs: string): string {
  const places = count(/\.([0#?]*)/.exec(signs)?.[1] ?? '', /[0#?]/g);
  const [mantissa, power] = value.toExponential(places).split('e') as [string, string];
  return `${mantissa}E${power[0]}${power.slice(1).padStart(2, '0')}`;
}

function numberIn({ pieces }: Section, value: number): string {
  const signs = pieces.map(({ words, text }) => (words ? '' : text)).join('');
  if (/general/i.test(signs)) {
    return pieces.map(({ words, text }) => (words ? text : '')).join('').trim() === '' ? general(value) : `${general(value)} ${pieces.filter(({ words }) => words).map(({ text }) => text).join('').trim()}`;
  }
  if (/E[+-]/i.test(signs)) {
    return scientific(value, signs);
  }
  // A fraction (`# ?/?`): the number itself says more than a rounded one.
  if (/[?#]\/[?#\d]/.test(signs)) {
    return general(value);
  }
  const dot = pieces.findIndex(({ words, text }) => !words && text === '.');
  const [whole, part] = dot < 0 ? [pieces, []] : [pieces.slice(0, dot), pieces.slice(dot + 1)];
  // Each `,` behind the last digit shows thousands.
  const thousands = /[0#?](,+)(?![,0#?]*[0#?])/.exec(signs)?.[1]?.length ?? 0;
  const shown = value * 100 ** count(signs, /%/g) / 1000 ** thousands;
  const places = part.filter(({ words, text }) => !words && DIGIT.test(text)).length;
  const [before, after = ''] = rounded(shown, places).split('.') as [string, string?];
  const text = decimals(part, after);
  return `${filled(whole, before === '0' && !signs.replace(/\..*/, '').includes('0') ? '' : before)}${/^\d/.test(text) ? '.' : ''}${text}`;
}

const isDate = ({ pieces }: Section): boolean => pieces.some(({ words, text }) => !words && /^(\[(h+|m+|s+)\]|[ymdhs])$/i.test(text)) && !pieces.some(({ words, text }) => !words && /[#?]/.test(text));

/** The part of the format `value` is shown by, and whether the part itself shows the minus. */
function sectionFor(sections: readonly Section[], value: number): { readonly section: Section; readonly minus: boolean } {
  const conditioned = sections.find(({ condition }) => condition?.(value) === true);
  if (conditioned !== undefined) {
    return { section: conditioned, minus: false };
  }
  if (sections.some(({ condition }) => condition !== undefined)) {
    return { section: sections.filter(({ condition }) => condition === undefined).at(-1) ?? { pieces: [{ text: 'General', words: false }] }, minus: false };
  }
  if (value < 0 && sections.length > 1) {
    return { section: sections[1]!, minus: true };
  }
  return { section: value === 0 && sections.length > 2 ? sections[2]! : sections[0]!, minus: false };
}

const GENERAL = /^general$/i;
/** Numbers alone with slashes: which one is the day? */
const SLASHED = /\b(?:d{1,2}\/m{1,2}|m{1,2}\/d{1,2})\/y{2,4}/i;

export function shownNumber(value: number, format: string, from1904 = false): string {
  const sections = GENERAL.test(format) ? null : sectionsOf(format.replace(SLASHED, 'yyyy-mm-dd'));
  if (sections === null) {
    return general(value);
  }
  const { section, minus } = sectionFor(sections, value);
  if (isDate(section)) {
    return shownDate(value, section.pieces, from1904) ?? general(value);
  }
  const text = numberIn(section, Math.abs(value)).replace(/\s+/g, ' ').trim();
  return value < 0 && !minus && /[1-9]/.test(text) ? `-${text}` : text;
}
