import { readCssEscapes, withoutCssComments } from '../css-text';
import { withoutEntities } from './address';

/**
 * What in a Mermaid diagram is loaded while it is drawn: a node with a picture (`A@{ img: "https://..." }`), a tag in a
 * label, a style with an address. An address that is only words, or the target of a click, is none. Mermaid draws in the
 * editor's page, so there is no drawing to look at before it loads; its source is all there is.
 */
const SHAPES = /@\{(?:[^}"]+|"[^"]*(?:"|$))*\}?/g;
const TAGS = /<(?:img|image|picture|source|video|audio|embed|object|iframe|input|link|use|feimage)[\s/][^>]*>?/gi;
const STYLES = /url\s*\(\s*["']?\s*(?!["'\s#)]|data:)[^)]*|@import[^;\n]*|image-set\s*\([^)]*|\b(?:src|image)\s*\(\s*(?:["']|var)[^)]*/gi;

/** The escapes of a quoted text in YAML and JSON: a node's facts and the settings of a diagram are written in them. */
const withoutEscapes = (text: string): string =>
  text
    .replace(/\\\r?\n[ \t]*/g, '')
    .replace(/\\(?:x([\da-f]{2})|u([\da-f]{4})|U([\da-f]{8}))/gi, (all, ...codes: (string | undefined)[]) => {
      const code = parseInt(codes.slice(0, 3).find((one) => one !== undefined)!, 16);
      return code <= 0x10ffff ? String.fromCodePoint(code) : all;
    });

/** Mermaid writes `&` in front of `#60;` itself. */
const readings = (source: string): readonly string[] => {
  const unescaped = withoutEscapes(source);
  return [source, unescaped, withoutEntities(unescaped.replace(/&?#(x?[\da-f]+|[a-z]+);/gi, (_all, code: string) => (/^\d|^x/i.test(code) ? `&#${code};` : `&${code};`)))];
};

const found = (text: string, pattern: RegExp): readonly string[] => [...text.matchAll(pattern)].map(([all]) => all.replace(/\s+/g, ' ').trim());

export function mermaidLoads(source: string): readonly string[] {
  const texts = readings(source);
  const styles = texts.flatMap((text) => [text, readCssEscapes(text), readCssEscapes(withoutCssComments(text))]).map(withoutCssComments);
  return [
    ...new Set([
      ...texts.flatMap((text) => found(text, SHAPES)).filter((shape) => /\bimg\b/i.test(shape)),
      ...texts.flatMap((text) => found(text, TAGS)),
      ...styles.flatMap((text) => found(text, STYLES)),
    ]),
  ];
}
