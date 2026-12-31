/** The number formats a model asks for, checked: with one Excel cannot read it calls the whole file damaged. */
import { sectionsOf } from '../../shared/office-files';

const LETTERS = /^(?:[ymdhsYMDHS]|AM\/PM|A\/P)$/i;
const BRACKETS = /^(?:h+|m+|s+|\$[^\]]*|(?:<=|>=|<>|<|>|=)\s*-?[\d.]+|black|blue|cyan|green|magenta|red|white|yellow|color ?\d+)$/i;

/** Null: Excel reads it. */
export function formatMistake(format: string): string | null {
  const sections = sectionsOf(format);
  if (sections === null || sections.length > 4 || format.length > 255 || !(format.match(/\[([^\]]*)\]/g) ?? []).every((inner) => BRACKETS.test(inner.slice(1, -1)))) {
    return `"${format}" is no number format of Excel`;
  }
  for (const { pieces } of sections) {
    const signs = pieces.filter(({ words }) => !words).map(({ text }) => text);
    const joined = signs.join('');
    const rest = /^\s*general\s*$/i.test(joined) ? [] : signs.filter((sign, at) => /[a-z]/i.test(sign) && !(/^e$/i.test(sign) && /^[+-]$/.test(signs[at + 1] ?? '')));
    if (rest.some((sign) => !sign.startsWith('[') && !LETTERS.test(sign))) {
      return `in the number format "${format}" words stand in quotation marks, e.g. 0.00 "EUR"`;
    }
    if (rest.length > 0 && /[#?]|(?<!s\.0*)0/i.test(joined)) {
      return `the number format "${format}" mixes signs of a date with those of a number. Words stand in quotation marks`;
    }
  }
  return null;
}
