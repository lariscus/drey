/** The addresses a page or a text names, as whole addresses: what the model may open once it knows something of the owner's. */
import { attribute, partsOf } from './page-tags';

const MOST = 5000;
const LINKING = new Set(['a', 'area', 'base']);

const isWeb = (address: string): boolean => /^https?:/i.test(address);

/** Every link of a page that was read at `address`. */
export function linksOf(html: string, address: string): readonly string[] {
  const found = new Set<string>();
  let base = address;
  let hasBase = false;
  for (const tag of partsOf(html)) {
    if (found.size >= MOST) {
      break;
    }
    const said = typeof tag === 'string' || tag.closes || !LINKING.has(tag.name) ? null : attribute(tag, 'href');
    if (typeof tag === 'string' || said === null || !URL.canParse(said, base)) {
      continue;
    }
    const link = new URL(said, base).href;
    if (tag.name === 'base') {
      base = hasBase ? base : link;
      hasBase = true;
    } else if (isWeb(link)) {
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
