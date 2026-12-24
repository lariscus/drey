/** The dock panels the plugins register, read from their sources. */
import { readdirSync, readFileSync } from 'node:fs';
import { filesIn, textOf } from './files';

/** The base's own conversation host registers the Assistant's panel (req-945 B2), read here like a plugin that is always on. */
export const BASE_HOST = 'conversation';
/** Search, the panel `find`: the base's too. */
export const BASE_SEARCH = 'search';

/** Where the base's own panels are registered. */
const BASE_PARTS: Readonly<Record<string, string>> = { [BASE_HOST]: 'src/app/conversation', [BASE_SEARCH]: 'src/app/search' };

const sourcesOf = (plugin: string): { readonly file: string; readonly lines: readonly string[] }[] =>
  filesIn([BASE_PARTS[plugin] ?? `plugins/${plugin}/renderer`], /\.ts$/).map((file) => ({ file, lines: textOf(file).split('\n') }));

type Source = ReturnType<typeof sourcesOf>[number];

/** The id an `id:` line names: a literal, or a constant of the same sources. */
function panelId(line: string, own: readonly Source[]): string | undefined {
  const [, literal, constant] = /^\s*id: (?:'([a-z0-9-]+)'|([A-Z][A-Z_]*)),?\s*$/.exec(line) ?? [];
  if (constant === undefined) {
    return literal;
  }
  const value = new RegExp(`const ${constant} = '([a-z0-9-]+)'`);
  return own.flatMap(({ lines }) => lines).map((one) => value.exec(one)?.[1]).find((id) => id !== undefined);
}

type Dock = 'left' | 'right' | 'bottom';

/** The dock panels a plugin's renderer registers: the id nearest above each `defaultDock`, that dock, and whether an `order` stands near. */
export function dockPanels(plugin: string): [string, Dock, boolean][] {
  const panels: [string, Dock, boolean][] = [];
  const own = sourcesOf(plugin);
  for (const { file, lines } of own) {
    lines.forEach((line, index) => {
      const dock = /defaultDock: '(left|right|bottom)'/.exec(line)?.[1];
      if (dock === undefined) {
        return;
      }
      for (let above = index - 1; above >= Math.max(0, index - 8); above--) {
        const id = panelId(lines[above] ?? '', own);
        if (id !== undefined) {
          panels.push([id, dock as Dock, lines.slice(above, index + 8).some((one) => /^\s*order: \d+,/.test(one))]);
          return;
        }
      }
      throw new Error(`${file}:${index + 1}: a defaultDock with no id above it -- the guard cannot read this panel`);
    });
  }
  return panels;
}

/** The plugins that ship switched on: a `plugin.json` without `defaultEnabled: false`, and not the sample. */
export function shippedSwitchedOn(): string[] {
  return readdirSync('plugins').filter((plugin) => {
    try {
      const manifest = JSON.parse(readFileSync(`plugins/${plugin}/plugin.json`, 'utf8')) as { defaultEnabled?: boolean };
      return plugin !== 'sample' && manifest.defaultEnabled !== false;
    } catch {
      return false; // no manifest: no plugin
    }
  });
}
