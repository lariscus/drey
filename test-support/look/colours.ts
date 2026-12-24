/** The colours of a token sheet, resolved the way the browser does: `var()`, `color-mix()`, translucent over a ground. */
import { textOf } from './files';

export type Rgba = readonly [number, number, number, number];
export type Tokens = Map<string, string>;

/** A sheet as `block` reads it: every rule starts on a line of its own. */
export const sheetText = (file: string): string => `\n${textOf(file)}`;

/** The declarations of the rule whose selector line is exactly `selector {`. */
export function block(selector: string, source: string): Tokens {
  const start = source.indexOf(`\n${selector} {`);
  if (start < 0) {
    throw new Error(`no block ${selector}`);
  }
  const body = source.slice(source.indexOf('{', start) + 1, source.indexOf('\n}', start));
  const out = new Map<string, string>();
  for (const m of body.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/^\s*(--[\w-]+)\s*:\s*([^;]+);/gm)) {
    out.set(m[1]!, m[2]!.trim());
  }
  return out;
}

export function parseColor(value: string): Rgba {
  const v = value.trim();
  if (v === 'transparent') {
    return [0, 0, 0, 0];
  }
  if (v === 'white') {
    return [255, 255, 255, 1];
  }
  if (v === 'black') {
    return [0, 0, 0, 1];
  }
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(v);
  if (short) {
    return [parseInt(short[1]!.repeat(2), 16), parseInt(short[2]!.repeat(2), 16), parseInt(short[3]!.repeat(2), 16), 1];
  }
  const hex = /^#([0-9a-f]{6})$/i.exec(v);
  if (hex) {
    const n = parseInt(hex[1]!, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 1];
  }
  const rgba = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)$/.exec(v);
  if (rgba) {
    return [Number(rgba[1]), Number(rgba[2]), Number(rgba[3]), rgba[4] === undefined ? 1 : Number(rgba[4])];
  }
  throw new Error(`cannot parse colour ${value}`);
}

/** Splits `a, b` at the top-level comma. */
function splitTop(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '(') depth++;
    else if (s[i] === ')') depth--;
    else if (s[i] === ',' && depth === 0) {
      out.push(s.slice(from, i).trim());
      from = i + 1;
    }
  }
  out.push(s.slice(from).trim());
  return out;
}

/** Resolves a token value to a colour: `var()`, `color-mix(in srgb, …)` (premultiplied), literals. */
function resolve(value: string, decls: Map<string, string>, depth = 0): Rgba {
  if (depth > 20) {
    throw new Error(`var() cycle at ${value}`);
  }
  const v = value.trim();
  const ref = /^var\((--[\w-]+)\)$/.exec(v);
  if (ref) {
    const next = decls.get(ref[1]!);
    if (next === undefined) {
      throw new Error(`undefined token ${ref[1]}`);
    }
    return resolve(next, decls, depth + 1);
  }
  const mix = /^color-mix\(in srgb,\s*([\s\S]+)\)$/.exec(v);
  if (mix) {
    const [a, b] = splitTop(mix[1]!);
    const part = (p: string): [Rgba, number | null] => {
      const m = /^([\s\S]+?)\s+([\d.]+)%$/.exec(p);
      return m ? [resolve(m[1]!, decls, depth + 1), Number(m[2]) / 100] : [resolve(p, decls, depth + 1), null];
    };
    const [ca, pa] = part(a!);
    const [cb, pb] = part(b!);
    const wa = pa ?? 1 - (pb ?? 0.5);
    const wb = pb ?? 1 - wa;
    const alpha = ca[3] * wa + cb[3] * wb;
    if (alpha === 0) {
      return [0, 0, 0, 0];
    }
    const ch = (i: number): number => (ca[i]! * ca[3] * wa + cb[i]! * cb[3] * wb) / alpha;
    return [ch(0), ch(1), ch(2), alpha];
  }
  return parseColor(v);
}

function over(fg: Rgba, bg: Rgba): Rgba {
  const a = fg[3];
  return [fg[0] * a + bg[0] * (1 - a), fg[1] * a + bg[1] * (1 - a), fg[2] * a + bg[2] * (1 - a), 1];
}

const toHex = (c: Rgba): string => `#${[c[0], c[1], c[2]].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;

/** A token of `base` as an opaque `#rrggbb`, composited onto `ground` when it is translucent. */
export function colourIn(base: Map<string, string>, token: string, ground?: string, extra?: Map<string, string>): string {
  const decls = extra ? new Map([...base, ...extra]) : base;
  const c = resolve(`var(${token})`, decls);
  if (c[3] >= 0.999) {
    return toHex(c);
  }
  if (ground === undefined) {
    throw new Error(`${token} is translucent; name a ground`);
  }
  return toHex(over(c, parseColor(colourIn(base, ground, undefined, extra))));
}
