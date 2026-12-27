/** The tags of an HTML text that show something of an address, read as a browser reads them. */
import { remoteAddress } from './address';

export interface HtmlPicture {
  readonly from: number;
  readonly to: number;
  /** Its addresses on the web. */
  readonly addresses: readonly string[];
}

/** Counts what was looked at: a text of thousands of tags that never end would keep the program for minutes. */
export class Effort {
  constructor(private left: number) {}

  spend(steps: number): void {
    this.left -= steps;
    if (this.left < 0) {
      throw new TooMuch();
    }
  }
}

export class TooMuch extends Error {}

const TAG = /<(?:img|image|source|video|audio|embed|object|iframe|input)(?=[\s/>])/gi;
const LOADING = new Set(['src', 'srcset', 'poster', 'data', 'href', 'xlink:href']);

/** Every one, also in a comment or in code: a stretch more is no harm, one overlooked is. */
export function htmlPictures(html: string, effort: Effort): readonly HtmlPicture[] {
  return [...html.matchAll(TAG)].flatMap(({ index, 0: opened }) => {
    const tag = readTag(html, index + opened.length, effort);
    return tag === null || tag.addresses.length === 0 ? [] : [{ from: index, ...tag }];
  });
}

const endOf = (text: string, stop: RegExp, from: number): number => {
  stop.lastIndex = from;
  return stop.exec(text)?.index ?? text.length;
};

/** The attributes from `start` on; null: the tag does not end, so it is none. */
function readTag(html: string, start: number, effort: Effort): Omit<HtmlPicture, 'from'> | null {
  const addresses: string[] = [];
  let at = start;
  for (;;) {
    const name = endOf(html, /[^\s/]/g, at);
    if (html[name] === '>') {
      effort.spend(name - start);
      return { to: name + 1, addresses };
    }
    const nameEnd = endOf(html, /[\s/>=]/g, name + 1);
    const equals = endOf(html, /\S/g, nameEnd);
    const value = html[equals] === '=' ? valueAt(html, endOf(html, /\S/g, equals + 1)) : { text: '', to: nameEnd };
    if (value === null || value.to >= html.length) {
      effort.spend(html.length - start);
      return null;
    }
    if (LOADING.has(html.slice(name, nameEnd).toLowerCase())) {
      addresses.push(...addressesIn(value.text));
    }
    at = value.to;
  }
}

function valueAt(html: string, from: number): { readonly text: string; readonly to: number } | null {
  const quote = html[from];
  if (quote === '"' || quote === "'") {
    const end = html.indexOf(quote, from + 1);
    return end < 0 ? null : { text: html.slice(from + 1, end), to: end + 1 };
  }
  const end = endOf(html, /[\s>]/g, from);
  return { text: html.slice(from, end), to: end };
}

/** The address itself, or those of a list for several sizes. */
const addressesIn = (value: string): readonly string[] =>
  [...new Set([value, ...value.split(/\s+/).map((one) => one.replace(/^,+/, ''))].flatMap((one) => remoteAddress(one) ?? []))];
