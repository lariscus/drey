/** The addresses a page or a text names, as whole addresses: what the model may open once it knows something of the owner's. */

const MOST = 5000;
/** One tag at most this long: a page of unclosed tags must not cost a search to its end for each of them. */
const HREF = /<(a|area|base)\b[^>]{0,4000}?\shref\s*=\s*(?:"([^"]{0,4000})"|'([^']{0,4000})'|([^\s"'>]{1,4000}))/gi;
const NAMED: Readonly<Record<string, string>> = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>' };

const decoded = (text: string): string =>
  text.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|(amp|quot|apos|lt|gt));/gi, (all, dec?: string, hex?: string, name?: string) => {
    const code = dec === undefined ? parseInt(hex ?? '', 16) : Number(dec);
    return name === undefined ? (code <= 0x10ffff ? String.fromCodePoint(code) : all) : NAMED[name.toLowerCase()]!;
  });

const isWeb = (address: string): boolean => /^https?:/i.test(address);

/** Every link of a page that was read at `address`. */
export function linksOf(html: string, address: string): readonly string[] {
  const found = new Set<string>();
  let base = address;
  let hasBase = false;
  for (const [, tag, double, single, bare] of html.matchAll(HREF)) {
    const said = decoded((double ?? single ?? bare ?? '').trim());
    if (!URL.canParse(said, base)) {
      continue;
    }
    const link = new URL(said, base).href;
    if (tag!.toLowerCase() === 'base') {
      base = hasBase ? base : link;
      hasBase = true;
    } else if (isWeb(link) && found.size < MOST) {
      found.add(link);
    }
  }
  return [...found];
}

/** Every address a plain text writes out, with and without the punctuation that may only end its sentence. */
export function addressesIn(text: string): readonly string[] {
  const found = new Set<string>();
  for (const [said] of text.matchAll(/https?:\/\/[^\s<>"'`]+/gi)) {
    for (const one of [said, withoutEnd(said)]) {
      if (URL.canParse(one) && found.size < MOST) {
        found.add(new URL(one).href);
      }
    }
  }
  return [...found];
}

/** The same for what a person writes: `ferries.example/fares` is an address too. */
export function addressesTyped(text: string): readonly string[] {
  const bare = [...text.matchAll(/(?<![\w@.:/-])[\p{L}\p{N}][\p{L}\p{N}-]*(?:\.[\p{L}\p{N}-]+)+(?::\d+)?(?:[/?#][^\s<>"'`]*)?/gu)].flatMap(([said]) => [said, withoutEnd(said)]);
  return [...addressesIn(text), ...bare.flatMap((said) => ['https', 'http'].map((scheme) => `${scheme}://${said}`)).filter((said) => URL.canParse(said)).map((said) => new URL(said).href)];
}

const withoutEnd = (said: string): string => said.replace(/[.,;:!?)\]}*_]+$/, '');
