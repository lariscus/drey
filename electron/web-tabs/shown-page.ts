/** A page as Drey names it: its address without what can hold a key, its title in one line. */
const TITLE_MAX = 200;

/** An address without what stands behind `?` and `#`, which can hold keys. */
export function shownAddress(address: string): { readonly site: string; readonly address: string } {
  const url = new URL(address);
  return { site: url.host, address: `${url.origin}${url.pathname}` };
}

export const oneLine = (title: string): string =>
  title
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, TITLE_MAX);
