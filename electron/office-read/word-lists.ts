/** What a paragraph's style and its list make of it: a heading of some level, and the number or sign in front, counted as Word counts. */
import { childOf, childrenOf, valueOf, type XmlNode } from './xml';

interface ListPlace {
  readonly list: string;
  readonly level: number;
}

interface Style {
  readonly basedOn?: string;
  readonly outline?: number;
  readonly numbering?: XmlNode;
}

interface Level {
  readonly format: string;
  readonly text: string;
  readonly start: number;
}

interface List {
  /** Lists over the same pattern count on together. */
  readonly counter: number[];
  readonly levels: ReadonlyMap<number, Level>;
  /** Where this list begins anew, by level. */
  readonly starts: Map<number, number>;
}

const HEADING = /^heading (\d)$/i;
const DEEPEST_STYLE = 20;

const whole = (text: string | undefined, otherwise: number): number => (/^-?\d+$/.test(text ?? '') ? Number(text) : otherwise);

function styleOf(style: XmlNode): Style {
  // Some files of Word call the title by its name in their language, and only its id is the same everywhere.
  const name = style.attributes['styleId'] === 'Title' ? 'title' : (valueOf(style, 'name') ?? '');
  const own = childOf(style, 'pPr');
  const heading = /^title$/i.test(name) ? 0 : HEADING.test(name) ? Number(HEADING.exec(name)![1]) - 1 : whole(valueOf(own, 'outlineLvl'), -1);
  const basedOn = valueOf(style, 'basedOn');
  const numbering = childOf(own, 'numPr');
  return { ...(basedOn === undefined ? {} : { basedOn }), ...(heading < 0 ? {} : { outline: heading }), ...(numbering === undefined ? {} : { numbering }) };
}

const levelsOf = (pattern: XmlNode | undefined): Map<number, Level> =>
  new Map(childrenOf(pattern, 'lvl').map((level) => [whole(level.attributes['ilvl'], 0), { format: valueOf(level, 'numFmt') ?? 'decimal', text: valueOf(level, 'lvlText') ?? '', start: whole(valueOf(level, 'start'), 1) }]));

function letters(count: number): string {
  return count < 1 ? String(count) : String.fromCharCode(97 + ((count - 1) % 26)).repeat(Math.ceil(count / 26));
}

const ROMAN = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']] as const;

function roman(count: number): string {
  if (count < 1 || count > 3999) {
    return String(count);
  }
  let left = count;
  let out = '';
  for (const [value, sign] of ROMAN) {
    out += sign.repeat(Math.floor(left / value));
    left %= value;
  }
  return out;
}

const NUMBERS: Readonly<Record<string, (count: number) => string>> = {
  lowerLetter: letters,
  upperLetter: (count) => letters(count).toUpperCase(),
  lowerRoman: roman,
  upperRoman: (count) => roman(count).toUpperCase(),
  decimalZero: (count) => String(count).padStart(2, '0'),
};

export class WordLists {
  private readonly styles: ReadonlyMap<string, Style>;
  private readonly lists: ReadonlyMap<string, List>;

  constructor(styles: XmlNode | undefined, numbering: XmlNode | undefined) {
    this.styles = new Map(childrenOf(styles, 'style').map((style) => [style.attributes['styleId'] ?? '', styleOf(style)]));
    const patterns = new Map(childrenOf(numbering, 'abstractNum').map((one) => [one.attributes['abstractNumId'] ?? '', { counter: [] as number[], levels: levelsOf(one) }]));
    this.lists = new Map(childrenOf(numbering, 'num').flatMap((num): [string, List][] => {
      const pattern = patterns.get(valueOf(num, 'abstractNumId') ?? '');
      if (pattern === undefined) {
        return [];
      }
      const changed = childrenOf(num, 'lvlOverride');
      const levels = new Map([...pattern.levels, ...changed.flatMap((one) => [...levelsOf(one)])]);
      const starts = new Map(changed.flatMap((one): [number, number][] => (childOf(one, 'startOverride') === undefined ? [] : [[whole(one.attributes['ilvl'], 0), whole(valueOf(one, 'startOverride'), 1)]])));
      return [[num.attributes['numId'] ?? '', { counter: pattern.counter, levels, starts }]];
    }));
  }

  /** The first answer of `read` along the styles a paragraph's style is based on. */
  private alongStyles<T>(id: string | undefined, read: (style: Style) => T | undefined): T | undefined {
    let style = id === undefined ? undefined : this.styles.get(id);
    for (let deep = 0; style !== undefined && deep < DEEPEST_STYLE; deep += 1) {
      const hit = read(style);
      if (hit !== undefined) {
        return hit;
      }
      style = style.basedOn === undefined ? undefined : this.styles.get(style.basedOn);
    }
    return undefined;
  }

  /** 1 to 6; null: it is no heading. */
  headingOf(properties: XmlNode | undefined): number | null {
    const direct = whole(valueOf(properties, 'outlineLvl'), -1);
    const outline = direct >= 0 ? direct : (this.alongStyles(valueOf(properties, 'pStyle'), (style) => style.outline) ?? 9);
    return outline > 8 ? null : Math.min(outline + 1, 6);
  }

  private placeOf(properties: XmlNode | undefined): ListPlace | null {
    const own = childOf(properties, 'numPr');
    const styled = this.alongStyles(valueOf(properties, 'pStyle'), (style) => style.numbering);
    const list = valueOf(own, 'numId') ?? valueOf(styled, 'numId');
    return list === undefined || list === '0' ? null : { list, level: whole(valueOf(own, 'ilvl') ?? valueOf(styled, 'ilvl'), 0) };
  }

  /** The sign or number in front of a paragraph, and how deep it stands; it counts on with each call. Null: it is in no list. */
  signOf(properties: XmlNode | undefined): { readonly sign: string; readonly level: number } | null {
    const place = this.placeOf(properties);
    const list = place === null ? undefined : this.lists.get(place.list);
    const level = place === null ? undefined : list?.levels.get(place.level);
    if (place === null || list === undefined || level === undefined) {
      return null;
    }
    this.count(list, place.level);
    if (level.format === 'bullet') {
      return { sign: '-', level: place.level };
    }
    const sign = level.format === 'none' ? '' : level.text.replace(/%(\d)/g, (_all, at: string) => {
      const other = Number(at) - 1;
      const { format, start } = list.levels.get(other) ?? { format: 'decimal', start: 1 };
      return (NUMBERS[format] ?? String)(list.counter[other] ?? start);
    });
    return { sign: sign.trim(), level: place.level };
  }

  private count({ counter, levels, starts }: List, at: number): void {
    const anew = starts.get(at);
    starts.delete(at);
    counter[at] = anew ?? (counter[at] === undefined ? (levels.get(at)?.start ?? 1) : counter[at] + 1);
    counter.length = at + 1;
  }
}
