/**
 * The catalog-key rule of `npm run test:affected` (req-1005). A string
 * catalog (`shared/i18n/catalog/en.json`, the crew's `crew.en.json`, a plugin's
 * `strings.en.json`) is imported by nearly every module that shows text, so the import graph
 * sends a one-key change to some 170 specs. A changed value can only change what code naming
 * that key shows; a removed or renamed key is a type error besides (`MessageKey`). So the
 * catalog stands for the files that name a changed key: the key in quotes, or one of its dotted
 * prefixes ending a literal (`` `service_window.action.${action}` ``, `'chat.phone.' + id`),
 * plus the specs that load the catalog directly. A template file (`.html`) stands for the
 * `.ts` files beside it.
 *
 * Fail wide: `null` (select as today) when the catalog is new or will not parse at either end,
 * when a changed key may be built with a computed head somewhere (a literal tail such as
 * `` `${area}.title` `` or `'.title'` whose segments sit inside the key after its first), or when
 * the namers are too many to hand to `vitest related` on one command line. What it misses: a key
 * built with no literal part at all (`` t(`${ns}${name}`) ``), or a spec that walks every key
 * through a module that is not a direct loader of the catalog; the block gate runs everything.
 */

/** The catalogs the rule covers. */
export const CATALOG_JSON = /^(shared\/i18n\/catalog\/en\.json|packages\/tickets-engine\/src\/words\/crew\.en\.json|plugins\/[^/]+\/strings\.en\.json)$/;

/** More namers than this goes back to today's rule (a command line has room for a few hundred paths). */
export const NAMER_CAP = 150;

/** A catalog's text as `{ key: value }`, flattened on dots; null when it is not a JSON object. */
export function flatCatalog(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const out = {};
  const walk = (obj, prefix) => {
    for (const [k, v] of Object.entries(obj)) {
      if (v !== null && typeof v === 'object' && !Array.isArray(v)) walk(v, `${prefix}${k}.`);
      else out[`${prefix}${k}`] = JSON.stringify(v);
    }
  };
  walk(parsed, '');
  return out;
}

/** The keys added, removed or with a changed value between two catalog texts; null when either will not parse. */
export function changedCatalogKeys(baseText, headText) {
  const before = baseText === null ? null : flatCatalog(baseText);
  const after = headText === null ? null : flatCatalog(headText);
  if (before === null || after === null) return null;
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  return [...keys].filter((k) => before[k] !== after[k]).sort();
}

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The proper dotted prefixes of a key, longest first: `a.b.c` -> `a.b`, `a`. */
export function keyPrefixes(key) {
  const parts = key.split('.');
  return parts.slice(1).map((_, i) => parts.slice(0, parts.length - 1 - i).join('.'));
}

/** A matcher for a text that names one of `keys`: the key quoted, or a prefix ending a literal before something computed. */
export function namingMatcher(keys) {
  const alternatives = [];
  for (const key of keys) {
    alternatives.push(`${escape(key)}[\`'"]`);
    for (const prefix of keyPrefixes(key)) alternatives.push(`${escape(prefix)}\\.(?:\\$\\{|[\`'"])`);
  }
  return new RegExp(`[\`'"](?:${alternatives.join('|')})`);
}

const TAIL = /(?:\}|\+\s*[`'"])\.([A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)*)(?=\.?(?:[`'"]|\$\{))/g;

/**
 * The literal tails in a text that may finish a key whose head is computed: `` `${x}.a.b` `` and
 * `x + '.a.b'` give `a.b`. A literal that is no key tail (a CSS selector `'.detail'`, `'.model-row'`) is not one.
 */
export function computedHeadTails(text) {
  return [...text.matchAll(TAIL)].map((m) => m[1]);
}

/** Whether a tail's segments sit inside `key` after its first segment, so the key may be built from a computed head. */
export function mayBeHeadBuilt(key, tails) {
  const inner = `.${key.split('.').slice(1).join('.')}.`;
  return key.includes('.') && tails.some((tail) => inner.includes(`.${tail}.`));
}

/**
 * The files that stand for a catalog change, or null (fail wide). `texts`: Map file -> text of the
 * files to search (`.ts` and `.html` under the source roots); `tails`: computedHeadTails of all of
 * them; `directLoaders`: the specs that load the catalog directly; `baseText`: null when it is new.
 */
export function catalogNamers({ baseText, headText, texts, tails, directLoaders }) {
  const keys = changedCatalogKeys(baseText, headText);
  if (keys === null || keys.some((k) => mayBeHeadBuilt(k, tails))) return null;
  if (keys.length === 0) return [...directLoaders].sort();
  const matcher = namingMatcher(keys);
  const namers = new Set(directLoaders);
  const tsFiles = [...texts.keys()].filter((f) => f.endsWith('.ts'));
  for (const [file, text] of texts) {
    if (!matcher.test(text)) continue;
    if (file.endsWith('.ts')) namers.add(file);
    else for (const ts of tsFiles.filter((f) => f.slice(0, f.lastIndexOf('/')) === file.slice(0, file.lastIndexOf('/')))) namers.add(ts);
  }
  return namers.size > NAMER_CAP ? null : [...namers].sort();
}

/**
 * `catalogNamers` over a repo: `(file) => namers | null | undefined` (undefined: not a catalog).
 * `graph` is test-affected-graph.mjs's; `gitFn` reads the base text; `readText(file)` the head's (null: gone).
 * The search texts are read once, on the first catalog asked about.
 */
export function catalogNamersInRepo({ graph, gitFn, base, readText }) {
  let scan = null;
  const cache = new Map();
  return (file) => {
    if (!CATALOG_JSON.test(file)) return undefined;
    if (cache.has(file)) return cache.get(file);
    if (scan === null) {
      const texts = new Map(graph.files.filter((f) => /\.(ts|html)$/.test(f)).map((f) => [f, readText(f) ?? '']));
      scan = { texts, tails: [...new Set([...texts.values()].flatMap(computedHeadTails))] };
    }
    const loaders = graph.importersOf(file);
    const directLoaders = [...loaders, ...loaders.flatMap((l) => graph.importersOf(l))].filter((f) => /\.spec\.(ts|mjs)$/.test(f));
    const namers = catalogNamers({ baseText: gitFn('show', `${base}:${file}`), headText: readText(file), ...scan, directLoaders });
    cache.set(file, namers);
    return namers;
  };
}
