import { readCssEscapes, withoutCssComments } from '../css-text';
import { remoteAddress, withoutEntities } from './address';
import { type Effort, htmlPictures } from './html-pictures';
import { nodePictures } from './mermaid-nodes';

const TAGS = /<(?:img|image|picture|source|video|audio|embed|object|iframe|input|link|use|feimage)[\s/][^>]*>?/gi;
const STYLES = /url\s*\(\s*(?!["']?\s*(?:[#)]|data:))(?:"[^"]*"|'[^']*'|[^)]*)|@import[^;\n]*|image-set\s*\([^)]*|\b(?:src|image)\s*\(\s*(?:"[^"]*"|'[^']*'|var[^)]*)/gi;
const STYLE_START = /^(?:@import\s*)?(?:url|src|image)?\s*\(?\s*["']?/i;

/** A quoted label on one line, with no tag in it: words, wherever the diagram says nothing of its looks. */
const LABEL = /[[({|]\s*"[^"<\n]*"\s*[\])}|]/g;
const LOOKS = /\b(?:style|classDef|linkStyle|\w*Style|themeCSS)\b/i;
const SETTINGS = /%%\s*\{|^\s*---/;

/** An address on the web, or what may hide one. */
const SUSPECT = /[\\/]{2}|:|\bvar\b/i;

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

const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim();

/**
 * What a Mermaid diagram loads while it is drawn: the picture of a node, a tag in a label, a style with an address.
 * An address that is only words, or the target of a click, is none. Mermaid draws in the editor's page, so there is no
 * drawing to look at before it loads; its source is all there is. Each is the address, for a change beside it is no new
 * load; what cannot be read stands there as it is written.
 */
export function mermaidLoads(source: string, effort: Effort): readonly string[] {
  effort.spend(source.length);
  const texts = readings(source);
  const styles = texts.map(withoutLabels).flatMap((text) => [text, readCssEscapes(text), readCssEscapes(withoutCssComments(text))]).map(withoutCssComments);
  return [...new Set([...nodePictures(source, readings, effort), ...texts.flatMap((text) => tagLoads(text, effort)), ...styles.flatMap(styleLoads)])];
}

/** In a source with settings nothing is taken out: they hold styles in quotes too. */
const withoutLabels = (text: string): string =>
  SETTINGS.test(text)
    ? text
    : text
        .split('\n')
        .map((line) => (LOOKS.test(line) ? line : line.replace(LABEL, ' ')))
        .join('\n');

function tagLoads(text: string, effort: Effort): readonly string[] {
  const read = new Map(htmlPictures(text, effort).map(({ from, addresses }) => [from, addresses]));
  return [...text.matchAll(TAGS)].flatMap(({ index, 0: tag }) => {
    const addresses = read.get(index) ?? [];
    const written = tag.match(/[\\/]{2}/g)?.length ?? 0;
    return written > addresses.length || (addresses.length === 0 && SUSPECT.test(tag)) ? [...addresses, oneLine(tag)] : addresses;
  });
}

function styleLoads(text: string): readonly string[] {
  return [...text.matchAll(STYLES)].flatMap(([style]) => {
    const address = remoteAddress(style.replace(STYLE_START, '').replace(/["']$/, ''));
    return address !== null ? [address] : SUSPECT.test(style) ? [oneLine(style)] : [];
  });
}
