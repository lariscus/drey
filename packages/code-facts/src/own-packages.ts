import path from 'node:path';
import { manifests, type Manifest } from './manifests';

/** Folders a build writes its output to, one or two deep: `dist/esm/store.js`. */
const BUILT = /^(?:dist|build|out|lib|esm|cjs|es)\/(?:(?:esm|cjs|es|src)\/)?/;
const CODE_END = /(?:\.d)?\.[cm]?[jt]sx?$/;

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** Every file a condition of `exports` may lead to. */
const targetsIn = (value: unknown): string[] => (typeof value === 'string' ? [value] : isRecord(value) ? Object.values(value).flatMap(targetsIn) : []);

/** The files of a package an import of `sub` may mean, by its manifest. */
function namedTargets({ exports, main, module, types }: Manifest, sub: string): string[] {
  const named = isRecord(exports) && Object.keys(exports).some((key) => key.startsWith('.')) ? exports : { '.': exports };
  const wanted = sub === '' ? '.' : `./${sub}`;
  const fitting = Object.entries(named).flatMap(([key, value]) => {
    const [before = '', after] = key.split('*');
    if (after === undefined) {
      return key === wanted ? targetsIn(value) : [];
    }
    return wanted.startsWith(before) && wanted.endsWith(after) ? targetsIn(value).map((target) => target.replaceAll('*', () => wanted.slice(before.length, wanted.length - after.length))) : [];
  });
  return [...fitting, ...(sub === '' ? [main, module, types].flatMap(targetsIn) : [])].map((target) => target.replace(/^\.\//, ''));
}

/** A path without its end, and the one of the source it was built from. */
function sourcesOf(target: string): string[] {
  const bare = target.replace(CODE_END, '');
  const built = bare.replace(BUILT, '');
  return [bare, ...(built === bare ? [] : [`src/${built}`, built, `src/lib/${built}`])];
}

/** The packages that lie in the tree itself: an import of one leads to its source, never to a build or an installed copy. */
export class OwnPackages {
  private readonly byFolder: ReadonlyMap<string, Manifest>;
  private readonly byName: ReadonlyMap<string, { readonly folder: string; readonly manifest: Manifest }>;

  constructor(files: ReadonlyMap<string, string>) {
    const all = manifests(files);
    this.byFolder = new Map(all.map(([file, manifest]) => [path.posix.dirname(file), manifest]));
    this.byName = new Map(all.flatMap(([file, manifest]) => (typeof manifest.name === 'string' ? [[manifest.name, { folder: path.posix.dirname(file), manifest }] as const] : [])));
  }

  /** The places in the tree `@scope/name/sub` may stand for, or `#name` for a file; null = no package of the tree. */
  placesOf(name: string, from: string): readonly string[] | null {
    if (name.startsWith('#')) {
      return this.ownNames(name, from);
    }
    const own = name.split('/').slice(0, name.startsWith('@') ? 2 : 1).join('/');
    const found = this.byName.get(own);
    if (found === undefined) {
      return null;
    }
    const sub = name.slice(own.length + 1).replace(CODE_END, '');
    const usual = sub === '' ? ['src/index', 'index', 'src/main', 'src/public-api', 'src/public_api'] : [`src/${sub}`, sub, `src/${sub}/index`, `${sub}/index`];
    return [...namedTargets(found.manifest, name.slice(own.length + 1)).flatMap(sourcesOf), ...usual].map((place) => path.posix.join(found.folder, place));
  }

  /** What the `imports` of the nearest manifest say of `#name`. */
  private ownNames(name: string, from: string): readonly string[] | null {
    let folder = path.posix.dirname(from);
    while (folder !== '.' && !this.byFolder.has(folder)) {
      folder = path.posix.dirname(folder);
    }
    const imports = this.byFolder.get(folder)?.['imports'];
    if (!isRecord(imports)) {
      return null;
    }
    const named = Object.fromEntries(Object.entries(imports).map(([key, value]) => [key.replace('#', './'), value]));
    return namedTargets({ exports: named }, name.slice(1)).flatMap(sourcesOf).map((place) => path.posix.join(folder, place));
  }
}
