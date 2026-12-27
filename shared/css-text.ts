/** CSS as a browser reads it, for whoever looks in it for what would be loaded. */

/** `\75 rl(` as CSS reads it: up to six digits and one space, or the escaped character itself. */
export const readCssEscapes = (text: string): string =>
  text.replace(/\\(?:([0-9a-f]{1,6})\s?|([^\n0-9a-f]))/gi, (_all, hex: string | undefined, plain: string | undefined) => {
    const code = hex === undefined ? 0 : parseInt(hex, 16);
    return hex === undefined ? (plain ?? '') : code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
  });

export const withoutCssComments = (text: string): string => text.replace(/\/\*[\s\S]*?\*\//g, '');
