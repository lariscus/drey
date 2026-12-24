/**
 * What a page answered about the picked element, read as data of a stranger. A script of the page cannot reach the world
 * the question is asked in, but the page decides what stands in it, and its process may be taken over. So nothing is
 * believed: each field is of its type or empty, cut to its length, without control characters; anything else that came
 * along is left behind.
 */
import type { ElementSourceHint, PageElement } from '../../../../shared/plugin-api';
import { foreignAddress, foreignFile, foreignTitle, withoutSecrets } from './foreign-address.js';

const LENGTH = { address: 2000, title: 200, selector: 1000, tag: 60, role: 60, name: 200, text: 500, style: 120, source: 300 } as const;
const STYLES = [
  'display', 'color', 'background-color', 'font-family', 'font-size', 'font-weight', 'line-height', 'text-align', 'padding', 'margin', 'gap',
  'border', 'border-radius', 'box-shadow', 'opacity',
] as const;
const FROM = ['react', 'angular', 'vue', 'svelte', 'attribute'] as const;
const MOST_HINTS = 5;
const MOST_FIELDS = 2000;
/** No page is this large; a number beyond it is no place on a screen. */
const MOST_PIXELS = 100_000;

export interface Place {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

type Bag = Readonly<Record<string, unknown>>;
const bag = (value: unknown): Bag => (typeof value === 'object' && value !== null ? (value as Bag) : {});

/** One line without control characters and without the marks that turn or hide text. */
export function foreignLine(value: unknown, most: number): string {
  return typeof value !== 'string'
    ? ''
    : value
        .slice(0, most * 4)
        .replace(/[\p{Cc}\p{Zl}\p{Zp}\s]+/gu, ' ')
        .replace(/[\p{Cf}\p{Cs}\p{Co}\p{Default_Ignorable_Code_Point}\u2800]/gu, '')
        .trim()
        .slice(0, most);
}

const pixels = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? Math.round(Math.max(-MOST_PIXELS, Math.min(MOST_PIXELS, value)) * 10) / 10 : 0);
const placeOf = (value: unknown): Place => {
  const { x, y, width, height } = bag(value);
  return { x: pixels(x), y: pixels(y), width: Math.max(0, pixels(width)), height: Math.max(0, pixels(height)) };
};

/** The same, and cleaned: the page can write an address into any of its texts. */
const foreignText = (value: unknown, most: number): string => withoutSecrets(foreignLine(value, most * 4)).slice(0, most);

function hintOf(value: unknown): ElementSourceHint | null {
  const { from, component, file, line, column } = bag(value);
  const known = FROM.find((one) => one === from);
  const place = { component: foreignText(component, LENGTH.source), file: foreignText(typeof file === 'string' ? foreignFile(file.slice(0, 2000)) : '', LENGTH.source) };
  if (known === undefined || (place.component === '' && place.file === '')) {
    return null;
  }
  const isCount = (one: unknown): one is number => Number.isInteger(one) && (one as number) > 0 && (one as number) < 10_000_000;
  return {
    from: known,
    ...(place.component === '' ? {} : { component: place.component }),
    ...(place.file === '' ? {} : { file: place.file }),
    ...(place.file !== '' && isCount(line) ? { line } : {}),
    ...(place.file !== '' && isCount(line) && isCount(column) ? { column } : {}),
  };
}

const hintsOf = (list: unknown): readonly ElementSourceHint[] => (Array.isArray(list) ? list.slice(0, MOST_HINTS).flatMap((one) => hintOf(one) ?? []) : []);

/** `said`: the JSON text the page's own world answered with; anything may stand in it. */
function saidHints(said: unknown): readonly ElementSourceHint[] {
  if (typeof said !== 'string' || said.length > 4000) {
    return [];
  }
  try {
    return hintsOf(JSON.parse(said)).filter((one) => one.from !== 'attribute'); // that kind is not its to say
  } catch {
    return [];
  }
}

/** `page` is what Drey itself knows of the tab; `null`: nothing was picked. */
export function readPicked(value: unknown, said: unknown, page: { readonly url: string; readonly title: string }): PageElement | null {
  const answer = bag(value);
  const tag = foreignLine(answer['tag'], LENGTH.tag);
  if (tag === '') {
    return null;
  }
  const styles = bag(answer['styles']);
  const { width, height } = placeOf(answer['viewport']);
  return {
    page: { address: foreignLine(foreignAddress(page.url), LENGTH.address), title: foreignText(foreignTitle(page.title, page.url), LENGTH.title) },
    selector: foreignText(answer['selector'], LENGTH.selector),
    tag,
    role: foreignText(answer['role'], LENGTH.role),
    name: foreignText(answer['name'], LENGTH.name),
    text: foreignText(answer['text'], LENGTH.text),
    box: placeOf(answer['box']),
    viewport: { width, height },
    styles: Object.fromEntries(STYLES.map((name) => [name, foreignText(styles[name], LENGTH.style)]).filter(([, style]) => style !== '')),
    source: [...hintsOf(answer['source']), ...saidHints(said)].slice(0, MOST_HINTS),
  };
}

/** Where the element and the form fields stand; null when the answer does not say it clearly, and then there is no picture. */
export function readPlaces(value: unknown): { readonly box: Place; readonly fields: readonly Place[] } | null {
  const { box, fields } = bag(value);
  return Array.isArray(fields) && fields.length <= MOST_FIELDS ? { box: placeOf(box), fields: fields.map(placeOf) } : null;
}
