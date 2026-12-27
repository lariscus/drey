/** Where an image may begin in a text, and what is known of the address it would load. */
import { imagesOf } from '../link-syntax';
import { remoteAddress } from './address';

export interface ImageMark {
  readonly at: number;
  /** `fresh`: it loads one of the new addresses. `other`: it loads none of them. `unknown`: it is written in a way that only trying tells. */
  readonly loads: 'fresh' | 'other' | 'unknown';
}

/** A definition, also in a quote or a list. */
const DEFINITION = /^[ \t>*+\-\d.)]*\[((?:\\.|[^[\]\\]){1,999})\]:\s*(<[^>\n]*>|\S+)/gm;

const labelled = (label: string): string => label.trim().replace(/\s+/g, ' ').toLowerCase().toUpperCase();

/** Every `![` of the text, those in code (`isCode`, comments among it) too: a piece of HTML may be drawn in a way this grammar takes for code. */
export function imageMarks(text: string, fresh: ReadonlySet<string>): { readonly marks: readonly ImageMark[]; readonly isCode: (at: number) => boolean } {
  const { images, closed } = imagesOf(text);
  const own = new Map(images.map(({ from, target }) => [from, target]));
  const closes = brackets(text);
  const definitions = definitionsOf(text);
  const isCode = (at: number): boolean => closed.some(({ from, to }) => from <= at && at < to);
  const loadsIt = (target: string): boolean => fresh.has(remoteAddress(target) ?? '');
  const judged = (at: number): ImageMark['loads'] => {
    const target = own.get(at) ?? embedded(text, at);
    if (target !== undefined) {
      return loadsIt(target) ? 'fresh' : 'other';
    }
    const targets = definitions.get(labelled(labelAt(text, at + 1, closes) ?? '')) ?? [];
    if (!targets.some(loadsIt)) {
      return targets.length > 0 ? 'other' : 'unknown';
    }
    // A piece may be drawn alone, and then a later definition of the same name counts.
    return loadsIt(targets[0]!) && !isCode(at) ? 'fresh' : 'unknown';
  };
  return { marks: [...text.matchAll(/!\[/g)].map(({ index }) => ({ at: index, loads: judged(index) })), isCode };
}

/** `![[target|words]]`, unless what follows makes a reference of it. */
function embedded(text: string, at: number): string | undefined {
  return text.startsWith('![[', at) ? /^!\[\[([^[\]|\n]*)(?:\|[^[\]\n]*)?\]\](?![[(])/.exec(text.slice(at, at + 4096))?.[1] : undefined;
}

/** The label of the reference whose words begin at `open`; null: it is none. */
function labelAt(text: string, open: number, closes: ReadonlyMap<number, number>): string | null {
  const close = closes.get(open);
  if (close === undefined || text[close + 1] === '(') {
    return null;
  }
  const end = closes.get(close + 1);
  return end === undefined || end === close + 2 ? text.slice(open + 1, close) : text.slice(close + 2, end);
}

/** Which `]` closes which `[`. */
function brackets(text: string): ReadonlyMap<number, number> {
  const [open, closes] = [[] as number[], new Map<number, number>()];
  for (const { index, 0: sign } of text.matchAll(/\\.|[[\]]/gs)) {
    if (sign === '[') {
      open.push(index);
    } else if (sign === ']' && open.length > 0) {
      closes.set(open.pop()!, index);
    }
  }
  return closes;
}

function definitionsOf(text: string): ReadonlyMap<string, readonly string[]> {
  const all = new Map<string, string[]>();
  for (const [, label, target] of text.matchAll(DEFINITION)) {
    const name = labelled(label!);
    all.set(name, [...(all.get(name) ?? []), target!]);
  }
  return all;
}
