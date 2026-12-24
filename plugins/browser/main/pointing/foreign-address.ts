/**
 * An address of a page as it may be handed on. What stands behind the question mark, and often behind the `#`, can be a
 * code that signs somebody in, so only the names of the parameters stay. What the path itself says is kept.
 */

/** A name a person gave; anything else may be the value itself. */
const NAME = /^[\w.[\]-]{1,30}$/;
/** A place inside an app, such as `#/orders/open`; everything else behind `#` is left out. */
const ROUTE = /^#!?\/[\w\-./~]*$/;

const nameOf = (pair: string): string => {
  const at = pair.indexOf('=');
  const name = pair.slice(0, Math.max(0, at)).replace(/%5B/gi, '[').replace(/%5D/gi, ']');
  return at > 0 && at < pair.length - 1 && NAME.test(name) ? `${name}=*` : '*';
};

/** Empty for anything that is no web address. */
export function foreignAddress(url: string): string {
  let address: URL;
  try {
    address = new URL(url);
  } catch {
    return '';
  }
  if (address.protocol !== 'http:' && address.protocol !== 'https:') {
    return '';
  }
  const path = address.pathname.replace(/;([\w-]{1,30})=[^;/]*/g, ';$1=*');
  const names = address.search.slice(1).split('&').filter((pair) => pair !== '').map(nameOf);
  return `${address.origin}${path}${names.length === 0 ? '' : `?${names.join('&')}`}${ROUTE.test(address.hash) ? address.hash : ''}`;
}

/** The same for every address that stands in a text of the page. */
export const withoutSecrets = (text: string): string => text.replace(/\bhttps?:\/\/[^\s"'<>]+/gi, (url) => foreignAddress(url) || '*');

/** A file as a development build names it, sometimes an address with a version behind it. */
export const foreignFile = (file: string): string => (/^https?:/i.test(file) ? foreignAddress(file) : file).replace(/\?.*$/, '');
