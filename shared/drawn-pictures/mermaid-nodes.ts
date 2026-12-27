/** The facts of a Mermaid node, `A@{ img: "https://..." }`, read as Mermaid reads them. */
import { parse } from 'yaml';
import { remoteAddress } from './address';
import type { Effort } from './html-pictures';

const FACTS = /@\{((?:[^}"]+|"[^"]*(?:"|$))*)\}?/y;
const KEY = /\bimg\b["']?\s*:/gi;

/** What Mermaid does with a source before it reads it: quotes of tags, comments, and signs written as `#58;`. */
function cleaned(source: string): string {
  const ended = source.lastIndexOf('>') + 1; // behind the last one no tag ends: to look for its end from each `<` takes minutes
  const tags = source.slice(0, ended).replace(/<(\w+)([^>]*)>/g, (_all, tag: string, rest: string) => `<${tag}${rest.replace(/="([^"]*)"/g, "='$1'")}>`);
  return (tags + source.slice(ended)).replace(/^[^\S\n]*%%(?!\{)[^\n]+\n?/gm, '');
}
const encoded = (source: string): string => source.replace(/#(\w+);/g, '\uFB02$1\uFB02');
const decoded = (text: string): string => text.replace(/\uFB02(\w+)\uFB02/g, (_all, code: string) => (/^\d/.test(code) ? `&#${code};` : `&${code};`));

/** The addresses its nodes load a picture from; where one cannot be read, the node as it stands. */
export function nodePictures(source: string, unescaped: (text: string) => readonly string[], effort: Effort): readonly string[] {
  return [source, cleaned(source), encoded(cleaned(source))].flatMap((text) =>
    [...text.matchAll(/@\{/g)].flatMap(({ index }) => {
      FACTS.lastIndex = index;
      const facts = FACTS.exec(text)?.[1] ?? '';
      effort.spend(facts.length);
      return /img|[\\&]/i.test(facts) ? picturesIn(facts, unescaped(facts)) : [];
    }),
  );
}

function picturesIn(facts: string, plain: readonly string[]): readonly string[] {
  const read = [`{\n${facts}\n}`, `${facts}\n`].map(factsOf);
  const pictures = read.flatMap((one) => (one !== null && 'img' in one ? [one['img']] : []));
  const named = Math.max(...plain.map((text) => [...text.matchAll(KEY)].length));
  const unread = named > (pictures.length > 0 ? 1 : 0) || (pictures.length === 0 && plain.some((text) => /\bimg\b/i.test(text)) && (read.every((one) => one === null) || /&\S/.test(facts)));
  return [...pictures.flatMap((picture) => remoteAddress(decoded(String(picture))) ?? []), ...(unread ? [facts.replace(/\s+/g, ' ').trim()] : [])];
}

function factsOf(text: string): Record<string, unknown> | null {
  try {
    const facts: unknown = parse(text, { logLevel: 'error' });
    return typeof facts === 'object' && facts !== null ? (facts as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
