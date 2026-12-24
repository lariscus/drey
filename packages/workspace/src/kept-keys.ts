import { isMap, isScalar, parseDocument } from 'yaml';

/**
 * The frontmatter keys a reader does not know, each kept as its source text: the key, its value and whatever
 * follows it up to the next top-level key, line endings as `\n`. Kept as text, not as a YAML value, so a save
 * writes it back byte for byte — `010` stays `010`, an empty value stays empty, quotes and comments stay
 * (review of milestone 851). Null when there is none or the frontmatter is not a map.
 */
export function keptKeysOf(front: string, known: ReadonlySet<string>): Readonly<Record<string, string>> | null {
  const text = front.replace(/\r\n/g, '\n');
  const contents = parseDocument(text).contents;
  if (!isMap(contents)) {
    return null;
  }
  const kept: Record<string, string> = {};
  contents.items.forEach((pair, at) => {
    const key = isScalar(pair.key) ? String(pair.key.value) : null;
    const start = isScalar(pair.key) ? pair.key.range?.[0] : undefined;
    if (key === null || known.has(key) || start === undefined) {
      return;
    }
    const next = contents.items[at + 1]?.key;
    const end = isScalar(next) ? (next.range?.[0] ?? text.length) : text.length;
    kept[key] = text.slice(start, end).trimEnd();
  });
  return Object.keys(kept).length === 0 ? null : kept;
}
