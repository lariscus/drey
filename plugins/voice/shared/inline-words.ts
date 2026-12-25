/** One stretch of Markdown as the words a voice says: no signs, no address letter by letter, no path. */
import type { SpokenWords } from './spoken-words';

const URL = /<?\bhttps?:\/\/(?:www\.)?([^\s/<>)\]]+)[^\s<>)\]]*>?/gi;
const MAIL = /<?\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+>?/g;
const HASH = /\b(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{7,64}\b/g;
/** A path that says so itself: a drive, a leading slash or dot, or an ending on its last part. */
const PATH = /(?<![\w/\\])(?:(?:[A-Za-z]:|~|\.{1,2})?[\\/](?:[\w.@-]+[\\/])*|(?:[\w.@-]+[\\/])+(?=[\w@-]+\.\w{1,5}\b))([\w@-][\w.@-]*)/g;
const FILE = /\b([\w-]+)\.([a-z]{1,4}\d?)\b(?!\.)/gi;

const lastPart = (path: string): string => path.split(/[\\/]/).filter((part) => part !== '').at(-1) ?? '';

/** `github` of `gist.github.com`: what a person calls the site. */
function siteName(host: string): string {
  const parts = host.replace(/:\d+$/, '').split('.');
  return parts.length > 1 ? (parts.at(-2) ?? host) : host;
}

function codeWords(code: string, words: SpokenWords): string {
  const plain = /^[^\s]*[\\/][^\s]*$/.test(code) ? lastPart(code) : code;
  return plain.replace(FILE, (_all, name: string, ending: string) => `${name} ${words.dot} ${ending}`).replace(/[`*{}<>$|=;]+/g, ' ');
}

const withoutLinks = (text: string): string =>
  text
    .replace(/!\[[^\]]*\](?:\([^)]*\)|\[[^\]]*\])/g, '')
    .replace(/!?\[\[([^\]|]*)(?:\|([^\]]*))?\]\]/g, (_all, target: string, alias?: string) => alias ?? lastPart(target))
    .replace(/\[\^[^\]]*\]/g, '')
    .replace(/\[([^\]]*)\](?:\([^)]*\)|\[[^\]]*\])/g, '$1');

export function inlineWords(markdown: string, words: SpokenWords): string {
  const text = withoutLinks(markdown)
    .replace(URL, (_all, host: string) => words.link(siteName(host)))
    .replace(MAIL, words.mail)
    .replace(/(`+)(.+?)\1/g, (_all, _marks, code: string) => codeWords(code.trim(), words))
    .replace(/<\/?[a-z][^>]*>/gi, '')
    .replace(PATH, (_all, last: string) => codeWords(last, words))
    .replace(HASH, words.id)
    .replace(/(\d)\s*[*×]\s*(?=\d)/g, `$1 ${words.times} `)
    .replace(/\s*(?:→|⇒|->|=>)\s*/g, ', ')
    .replace(/\s&\s/g, ` ${words.and} `)
    .replace(/(?<=[\p{L}\d])_(?=[\p{L}\d])/gu, ' ')
    .replace(/\*|_|~~|==|`|\\(?=[^\s\w])/g, '')
    .replace(/(^|\s)#(?=[\p{L}\d])/gu, '$1')
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, '')
    .replace(/\s+/g, ' ')
    .replace(/\s+([.,;:!?])/g, '$1')
    .trim();
  return /[\p{L}\d]/u.test(text) ? text : '';
}
