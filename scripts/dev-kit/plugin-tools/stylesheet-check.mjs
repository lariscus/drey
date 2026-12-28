/**
 * The stylesheets of a plugin's window side, held against `css` in plugin.json. Drey links what that list names and
 * nothing else, so a stylesheet beside it would be in the package and never loaded.
 */
import { existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import path from 'node:path';

/** `@import "x.css"` and `@import url(x.css)`; one in a comment is taken out before. */
const IMPORTS = /@import\s+(?:url\(\s*)?["']?([^"')\s;]+)/g;

/**
 * The sentence that ends the build, or null when Drey loads every stylesheet. `out` is the built folder, `bundled` the
 * stylesheets the code imports: the build writes those into one file of its own, which wants a name like any other.
 */
export function unloadedSheets(plugin, out, css, bundled) {
  const loaded = withImports(out, css);
  const inCode = new Set(bundled.map((file) => realpathSync(file)));
  const unloaded = sheetsOf(out).filter((sheet) => {
    const source = path.join(plugin, sheet);
    return !loaded.has(sheet) && !(existsSync(source) && inCode.has(realpathSync(source)));
  });
  if (unloaded.length === 0) return null;
  const line = `"css": [${[...css, ...unloaded].map((sheet) => JSON.stringify(sheet)).join(', ')}]`;
  return `Drey does not load ${unloaded.join(' and ')}, because plugin.json does not name ${unloaded.length === 1 ? 'it' : 'them'}: write ${line} in plugin.json.`;
}

/** The stylesheets of the built window side, as plugin.json would name them. */
function sheetsOf(out) {
  const folder = path.join(out, 'renderer');
  if (!existsSync(folder)) return [];
  return readdirSync(folder, { recursive: true })
    .map((name) => `renderer/${name.replaceAll('\\', '/')}`)
    .filter((name) => name.endsWith('.css'))
    .sort();
}

/** `css` and every stylesheet that one of them imports, directly or through another. */
function withImports(out, css) {
  const loaded = new Set(css);
  for (const sheet of loaded) {
    const file = path.join(out, sheet);
    if (!existsSync(file)) continue;
    const text = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const [, target] of text.matchAll(IMPORTS)) loaded.add(path.posix.join(path.posix.dirname(sheet), target));
  }
  return loaded;
}
