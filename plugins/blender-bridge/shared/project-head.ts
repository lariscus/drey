/**
 * The YAML head of the Blender project file, read by a small parser of the subset the file uses: `key: value`, quoted
 * text, comments, `{ a: b, c: d }` and `[a, b]` (also over several lines), and one level of indented `key: value`
 * lines, so a plugin installed from a `.zip` needs no package of the app. An entry it cannot read is null, which
 * leaves its default. `specs/blender-project-cases.json` holds what this reader and the one of `blender-crew` both
 * read, and how. Pure.
 */
export type Value = string | number | boolean | null | Value[] | { [key: string]: Value };

/**
 * Where a quoted text that starts at `from` ends (the index after its closing quote), or the text's length when it is
 * left open. In double quotes a backslash takes the next character with it; in single quotes `''` is a quote.
 */
function quoteEnd(text: string, from: number): number {
  const quote = text[from];
  for (let i = from + 1; i < text.length; i++) {
    const pair = quote === '"' ? text[i] === '\\' : text[i] === quote && text[i + 1] === quote;
    if (pair) {
      i++;
    } else if (text[i] === quote) {
      return i + 1;
    }
  }
  return text.length;
}

/** A quote opens a text only where a value or a key begins; anywhere else it is a character of the text. */
const opensQuote = (text: string, at: number): boolean => (text[at] === '"' || text[at] === "'") && /(^|[{[,:]|^\s*-\s)\s*$/.test(text.slice(0, at));

/** Cuts a `# comment` that stands outside quotes, at the start or after a space. */
function withoutComment(line: string): string {
  for (let i = 0; i < line.length; i++) {
    if (opensQuote(line, i)) {
      i = quoteEnd(line, i) - 1;
    } else if (line[i] === '#' && (i === 0 || /\s/.test(line[i - 1]))) {
      return line.slice(0, i).trimEnd();
    }
  }
  return line.trimEnd();
}

/** Splits `a, {b, c}, "d, e"` at its top-level commas; null when its brackets do not pair up. */
function splitItems(text: string): string[] | null {
  const items: string[] = [];
  const closers: string[] = [];
  let from = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (opensQuote(text, i)) {
      i = quoteEnd(text, i) - 1;
    } else if (ch === '{' || ch === '[') {
      closers.push(ch === '{' ? '}' : ']');
    } else if (ch === '}' || ch === ']') {
      if (closers.pop() !== ch) {
        return null;
      }
    } else if (ch === ',' && closers.length === 0) {
      items.push(text.slice(from, i));
      from = i + 1;
    }
  }
  items.push(text.slice(from));
  return closers.length === 0 ? items.map((item) => item.trim()).filter((item) => item !== '') : null;
}

/**
 * A quoted text without its quotes; null when it is not one whole quoted text, or holds an escape other than JSON's,
 * which are the ones the Blender bridge writes.
 */
function unquoted(raw: string): string | null {
  if (raw.startsWith("'")) {
    return /^'(?:[^']|'')*'$/.test(raw) ? raw.slice(1, -1).replace(/''/g, "'") : null;
  }
  try {
    return JSON.parse(raw) as string;
  } catch {
    return null;
  }
}

/** `key: value`, the key plain or quoted. */
function keyValue(text: string): [string, string] | null {
  const from = text.length - text.trimStart().length;
  const quoted = opensQuote(text, from);
  const end = quoted ? quoteEnd(text, from) : text.indexOf(':');
  const rest = end < 0 ? null : /^\s*:\s*(.*)$/s.exec(text.slice(end));
  const key = rest === null ? null : quoted ? unquoted(text.slice(from, end)) : text.slice(0, end).trim();
  return rest === null || key === null || key === '' ? null : [key, rest[1]];
}

/** The items of a value in one pair of brackets; null when it is not one. */
function itemsOf(text: string, open: string, close: string): string[] | null {
  return text.length > 1 && text.startsWith(open) && text.endsWith(close) ? splitItems(text.slice(1, -1)) : null;
}

export function parseScalar(raw: string): Value {
  const text = withoutComment(raw).trim();
  if (text.startsWith('{')) {
    const map: { [key: string]: Value } = {};
    for (const part of itemsOf(text, '{', '}') ?? []) {
      const kv = keyValue(part);
      if (kv !== null) {
        map[kv[0]] = parseScalar(kv[1]);
      }
    }
    return map;
  }
  if (text.startsWith('[')) {
    return (itemsOf(text, '[', ']') ?? []).map(parseScalar);
  }
  if (/^["']/.test(text)) {
    return unquoted(text);
  }
  if (text === 'true' || text === 'false') {
    return text === 'true';
  }
  // A number only when it is written as one is: a scene may be called 007.
  if (/^-?\d+(\.\d+)?$/.test(text) && String(Number(text)) === text) {
    return Number(text);
  }
  return text === '' || text === '~' || text === 'null' || /^[}\],|>&*!%@`]|^[-?]\s|:(\s|$)|\s#/.test(text) ? null : text;
}

/** The lines without comments and blank ones; a value that opens a bracket takes the indented lines up to its end. */
function valueLines(head: string): string[] {
  const lines: string[] = [];
  let open = false;
  for (const raw of head.split(/\r?\n/)) {
    const line = withoutComment(raw);
    if (line.trim() === '') {
      continue;
    }
    if (open && /^(\s|[}\]])/.test(line)) {
      lines[lines.length - 1] += ` ${line.trim()}`;
    } else {
      lines.push(line);
    }
    const last = lines[lines.length - 1];
    const value = keyValue(last)?.[1] ?? '';
    open = /^[{[]/.test(value) && splitItems(value) === null;
  }
  return lines;
}

/** The head as nested values: top-level keys, one indented level of block maps below a key without a value. */
export function parseHead(head: string): { [key: string]: Value } {
  const out: { [key: string]: Value } = {};
  let open: { [key: string]: Value } | null = null;
  for (const line of valueLines(head)) {
    const kv = keyValue(line);
    if (kv === null) {
      continue;
    }
    if (/^\s/.test(line) && open !== null) {
      open[kv[0]] = parseScalar(kv[1]);
    } else if (kv[1].trim() === '') {
      open = {};
      out[kv[0]] = open;
    } else {
      open = null;
      out[kv[0]] = parseScalar(kv[1]);
    }
  }
  return out;
}
