/** Addresses as a browser reads them, so that no way of writing one hides where it leads. */

const NAMED: Readonly<Record<string, string>> = { colon: ':', sol: '/', bsol: '\\', tab: '', newline: '', amp: '&', period: '.', lt: '<', gt: '>', quot: '"', apos: "'", lpar: '(', rpar: ')' };

/** `&#58;` and `&colon;` as what they stand for. */
export const withoutEntities = (text: string): string =>
  text.replace(/&(?:#0*(\d{1,7})|#x0*([\da-f]{1,6})|(colon|sol|bsol|tab|newline|amp|period|lt|gt|quot|apos|lpar|rpar));?/gi, (all, dec?: string, hex?: string, name?: string) => {
    const code = dec === undefined ? parseInt(hex ?? '', 16) : Number(dec);
    return name !== undefined ? NAMED[name.toLowerCase()]! : code <= 0x10ffff ? String.fromCodePoint(code) : all;
  });

const plain = (address: string): string => withoutEntities(address).replace(/^[\u0000- <]+|>\s*$|\\(?=[:/])|[\t\r\n]/g, '');

/** The address on the web that `written` leads to, always spelled the same way; null: it leads to none. */
export function remoteAddress(written: string): string | null {
  const address = plain(written);
  if (!/^(?:https?:|[\\/]{2})/i.test(address)) {
    return null;
  }
  const whole = /^h/i.test(address) ? address : `https:${address}`;
  return URL.canParse(whole) ? new URL(whole).href : whole;
}
