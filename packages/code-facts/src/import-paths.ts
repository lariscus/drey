import path from 'node:path';
import type ts from 'typescript';
import { isSettingsFile } from './tree-files';

type Json = Readonly<Record<string, unknown>>;
const isJson = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);

/** One name of a settings file with the files it may stand for. */
interface ImportPath {
  readonly before: string;
  readonly after: string;
  readonly targets: readonly string[];
}

/** A path of the tree's own settings inside the tree; null for one that leaves it. */
function insideTree(base: string, target: string): string | null {
  const joined = path.posix.normalize(path.posix.join(base, target.replaceAll('\\', '/')));
  return /^(\.\.|\/|[a-z]:)/i.test(joined) || /^(\/|[a-z]:)/i.test(target) ? null : joined;
}

const texts = (value: unknown): string[] => (typeof value === 'string' ? [value] : Array.isArray(value) ? value.filter((one): one is string => typeof one === 'string') : []);

/**
 * The names a project gives its folders in `tsconfig.json` (`@core/*`), as each file sees them: the settings in its own
 * folder first, then those further up. Only settings inside the tree are read, and only these names of them.
 */
export class ImportPaths {
  private readonly byFolder = new Map<string, readonly ImportPath[]>();
  private readonly read = new Map<string, Json | null>();

  constructor(
    private readonly typescript: typeof ts,
    private readonly files: ReadonlyMap<string, string>,
  ) {
    for (const file of [...files.keys()].filter(isSettingsFile).sort()) {
      const folder = path.posix.dirname(file);
      this.byFolder.set(folder, [...(this.byFolder.get(folder) ?? []), ...this.pathsOf(file, new Set())]);
    }
  }

  /** The places in the tree a name may stand for, the best first; `known` = the settings name it. */
  placesOf(name: string, from: string): { readonly places: readonly string[]; readonly known: boolean } {
    const found: ImportPath[] = [];
    for (let folder = path.posix.dirname(from); ; folder = path.posix.dirname(folder)) {
      const fitting = (this.byFolder.get(folder) ?? []).filter(({ before, after }) => name.length >= before.length + after.length && name.startsWith(before) && name.endsWith(after));
      found.push(...fitting.sort((a, b) => b.before.length - a.before.length));
      if (folder === '.') {
        break;
      }
    }
    const places = found.flatMap(({ before, after, targets }) => targets.map((target) => target.replace('*', () => name.slice(before.length, name.length - after.length))));
    return { places: [...new Set(places)], known: found.some(({ before }) => before !== '') };
  }

  /** What one file names, or what the file it stands on names when it says nothing itself. `followed` = the files on the way, each once. */
  private pathsOf(file: string, followed: Set<string>): ImportPath[] {
    const settings = followed.has(file) ? null : this.settingsOf(file);
    followed.add(file);
    if (settings === null) {
      return [];
    }
    const options = isJson(settings['compilerOptions']) ? settings['compilerOptions'] : {};
    const base = typeof options['baseUrl'] === 'string' ? insideTree(path.posix.dirname(file), options['baseUrl']) : null;
    const own = isJson(options['paths']) ? Object.entries(options['paths']).flatMap(([name, targets]) => importPath(name, texts(targets), base ?? path.posix.dirname(file))) : null;
    const below = texts(settings['extends']).flatMap((other) => this.extended(file, other, followed));
    return [...(own ?? below), ...(base === null ? [] : importPath('*', ['*'], base))];
  }

  private extended(file: string, other: string, followed: Set<string>): ImportPath[] {
    const target = other.startsWith('.') ? insideTree(path.posix.dirname(file), other) : null;
    return target === null ? [] : this.pathsOf(target.endsWith('.json') ? target : `${target}.json`, followed);
  }

  private settingsOf(file: string): Json | null {
    let settings = this.read.get(file);
    if (settings === undefined) {
      const text = this.files.get(file);
      const config: unknown = text === undefined ? null : this.typescript.parseConfigFileTextToJson(file, text).config;
      settings = isJson(config) ? config : null;
      this.read.set(file, settings);
    }
    return settings;
  }
}

function importPath(name: string, targets: readonly string[], base: string): ImportPath[] {
  const [before = '', after] = name.split('*');
  const inside = targets.flatMap((target) => insideTree(base, target) ?? []);
  return inside.length === 0 ? [] : [{ before, after: after ?? '', targets: inside }];
}
