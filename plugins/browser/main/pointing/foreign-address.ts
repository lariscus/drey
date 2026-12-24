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
  const path = address.pathname.replace(/(;|&|%3B|%26|%3F|%23)([^=;&/%]{1,30})(?:=|%3D)[^;&/]*/gi, '$1$2=*');
  const names = address.search.slice(1).split('&').filter((pair) => pair !== '').map(nameOf);
  return `${address.origin}${path}${names.length === 0 ? '' : `?${names.join('&')}`}${ROUTE.test(address.hash) ? address.hash : ''}`;
}

/**
 * A text of the page without what an address in it may give away: values of parameters, also in a half address, a user
 * name and password before the host, and all of an address that is its own content (`data:`).
 */
export const withoutSecrets = (text: string): string =>
  text
    .replace(/\bdata:[\w.+/-]*[;,]\S*/gi, 'data:*')
    .replace(/\/\/[^\s/<>]*@/g, '//')
    .replace(/\bhttps?:\/\/[^\s"'<>]+/gi, (url) => foreignAddress(url) || '*')
    .replace(/\bwww\.[^\s"'<>]+/gi, (url) => foreignAddress(`http://${url}`).slice('http://'.length) || '*')
    .replace(/([?&#;])([^\s=?&#;]+=[^\s&#;]+)/g, (_all, mark: string, pair: string) => `${mark}${nameOf(pair)}`);

const plain = (text: string): string => {
  const short = text.trim().replace(/^https?:\/\//i, '');
  try {
    return decodeURIComponent(short);
  } catch {
    return short;
  }
};

/** Empty for a page without a title of its own: the browser then says its address in that place. */
export function foreignTitle(title: string, url: string): string {
  let address: URL;
  try {
    address = new URL(url);
  } catch {
    return title;
  }
  const said = plain(title);
  const place = plain(address.pathname + address.search + address.hash);
  // By its end too: the browser writes the host in another way than the address does (`münchen.example`).
  return said.startsWith(`${address.host}/`) || said === address.host || (place.length > 1 && said.endsWith(place)) ? '' : title;
}

/** A file as a development build names it, sometimes an address with a version behind it. */
export const foreignFile = (file: string): string => (/^https?:/i.test(file) ? foreignAddress(file) : file).replace(/\?.*$/, '');
