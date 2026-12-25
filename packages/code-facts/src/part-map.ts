import { parse } from 'yaml';

/** `docs/architecture/parts-of-code.yaml` as it is read: every key may be missing. */
interface PartsFile {
  readonly parts: Readonly<Record<string, readonly string[]>>;
  readonly guards: readonly string[] | null;
  readonly formats: readonly string[] | null;
  readonly sdk: readonly string[] | null;
}

const BY_FOLDER = new Set(['packages', 'plugins', 'libs', 'apps', 'services', 'modules']);
const GUARD_BY_NAME = /(^|\/)(access|read-deny|local-only|path-guard|navigation-guard|content-security-policy|block-list|consent\w*|permission[\w-]*|tool-approval|trust[\w-]*)(\/|[\w-]*\.ts$)/;
const FORMAT_BY_NAME = /^specs\/.*(schema|format)/;
const SDK_BY_NAME = /^shared\/plugin-api\//;

const under = (folder: string, file: string): boolean => file === folder || file.startsWith(`${folder.replace(/\/$/, '')}/`);

function names(value: unknown, key: string): readonly string[] | null {
  if (value === undefined || value === null) {
    return null;
  }
  const list = typeof value === 'string' ? [value] : value;
  if (!Array.isArray(list) || !list.every((entry) => typeof entry === 'string' && entry.trim() !== '')) {
    throw new Error(`parts-of-code.yaml: ${key} must be a list of folders or files`);
  }
  return (list as string[]).map((entry) => entry.trim().replaceAll('\\', '/').replace(/\/$/, ''));
}

function parsePartsFile(text: string): PartsFile {
  let read: unknown;
  try {
    read = parse(text, { maxAliasCount: 0 }) ?? {};
  } catch {
    throw new Error('parts-of-code.yaml: it is no YAML that can be read');
  }
  if (typeof read !== 'object' || read === null || Array.isArray(read)) {
    throw new Error('parts-of-code.yaml: expected keys, found something else');
  }
  const { parts, guards, formats, sdk } = read as Record<string, unknown>;
  if (parts !== undefined && parts !== null && (typeof parts !== 'object' || Array.isArray(parts))) {
    throw new Error('parts-of-code.yaml: parts must name each part with its folders');
  }
  const named = Object.entries(parts ?? {}).map(([name, folders]) => [name, names(folders, `parts.${name}`) ?? []] as const);
  return { parts: Object.fromEntries(named), guards: names(guards, 'guards'), formats: names(formats, 'formats'), sdk: names(sdk, 'sdk') };
}

/** Which part and which region a file belongs to: as the project's own file says, else by its folders. */
export class PartMap {
  /** The longest folder first, so that a part inside another one wins. */
  private readonly folders: readonly (readonly [folder: string, part: string])[];
  private readonly file: PartsFile;

  constructor(
    private readonly text: string | null,
    /** Where a file lies that this one does not name. */
    private readonly unnamed: (file: string) => readonly [folder: string, part: string] | undefined = () => undefined,
  ) {
    this.file = text === null ? { parts: {}, guards: null, formats: null, sdk: null } : parsePartsFile(text);
    this.folders = Object.entries(this.file.parts)
      .flatMap(([part, folders]) => folders.map((folder) => [folder, part] as const))
      .sort(([a], [b]) => b.length - a.length);
  }

  /** The map a project's own file draws; the one without a file where that cannot be read. */
  static orNone(text: string | null): PartMap {
    try {
      return new PartMap(text);
    } catch {
      return new PartMap(null);
    }
  }

  /**
   * This map, with the new parts another one names: they hold files that this one does not name and that are not among the
   * `known` ones. A name that a part has or had is none of a new part: whoever takes it over would hide behind that part.
   */
  with(later: PartMap, known: readonly string[]): PartMap {
    const [taken, isKnown] = [new Set([...this.names(known), ...known.map((file) => later.part(file))]), new Set(known)];
    return new PartMap(this.text, (file) => {
      const named = isKnown.has(file) ? undefined : later.named(file);
      return named === undefined || taken.has(named[1]) ? undefined : named;
    });
  }

  /** The parts it names, and those these files lie in. */
  private names(files: readonly string[]): readonly string[] {
    return [...Object.keys(this.file.parts), ...files.map((file) => this.part(file))];
  }

  part(file: string): string {
    return this.place(file).part;
  }

  /** The name the project's own file gives the part; null when it names none. */
  nameOf(file: string): string | null {
    return this.named(file)?.[1] ?? null;
  }

  /**
   * Whether it draws every border the other one drew between these files, gives no part the name another one had, and still
   * names every file, guard, format and SDK that had a name. One that is gone or cannot be read follows nothing.
   */
  follows(other: PartMap, files: readonly string[]): boolean {
    const before = new Map<string, string>();
    const old = new Set(other.names(files));
    const isDrawn = files.every((file) => {
      const [had, has] = [other.part(file), this.part(file)];
      const same = before.get(has) ?? had;
      before.set(has, same);
      return same === had && (has === had || !old.has(has)) && (other.nameOf(file) === null || this.nameOf(file) !== null);
    });
    return this.text !== null && isDrawn && (['guards', 'formats', 'sdk'] as const).every((key) => {
      const [had, has] = [other.file[key], this.file[key]];
      return had === null ? has === null : has !== null && had.every((one) => has.includes(one));
    });
  }

  /** The part and the first folder below it; two folders in a plugin, whose first says only main or renderer. */
  region(file: string): string {
    const { part, folder } = this.place(file);
    const below = file.slice(folder === '' ? 0 : folder.length + 1).split('/').slice(0, -1);
    const inPlugin = part === folder && folder.startsWith('plugins/');
    const kept = !inPlugin && (below[0] === 'src' || below[0] === 'app') ? below.slice(1) : below;
    return [part, ...kept.slice(0, inPlugin ? 2 : 1)].join('/');
  }

  isGuard(file: string): boolean {
    return this.file.guards === null ? GUARD_BY_NAME.test(file) : this.file.guards.some((guard) => under(guard, file));
  }

  isFormat(file: string): boolean {
    return this.file.formats === null ? FORMAT_BY_NAME.test(file) : this.file.formats.some((format) => under(format, file));
  }

  isSdk(file: string): boolean {
    return this.file.sdk === null ? SDK_BY_NAME.test(file) : this.file.sdk.some((sdk) => under(sdk, file));
  }

  private named(file: string): readonly [folder: string, part: string] | undefined {
    return this.folders.find(([folder]) => under(folder, file));
  }

  private place(file: string): { readonly part: string; readonly folder: string } {
    const named = this.named(file) ?? this.unnamed(file);
    if (named !== undefined) {
      return { part: named[1], folder: named[0] };
    }
    const folders = file.split('/').slice(0, -1);
    const folder = folders.slice(0, BY_FOLDER.has(folders[0] ?? '') ? 2 : 1).join('/') || '.';
    return { part: folder, folder: folder === '.' ? '' : folder };
  }
}
