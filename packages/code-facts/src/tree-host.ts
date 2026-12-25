import path from 'node:path';
import type ts from 'typescript';
import { ImportPaths } from './import-paths';
import type { LibraryFiles } from './library-files';
import { OwnPackages } from './own-packages';
import { isTestFile } from './tree-files';

/** Where the tree stands for the compiler: a name of no real folder, so no look for a file can leave the tree. */
export const TREE_ROOT = '/__tree__';

type TypeScript = typeof ts;

/** What an import brings in that is no code. */
const NO_CODE = /\.(css|scss|sass|less|styl|svg|png|jpe?g|gif|webp|avif|ico|woff2?|ttf|json5?|jsonc|txt|md|mdx|html?|xml|ya?ml|csv|mp3|mp4|wav|webm|pdf)(\?.*)?$|\?(raw|url|inline)$/i;
const CODE_ENDS = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs'];

/**
 * What the compiler sees: the files of a tree out of memory, and its own library. Nothing of the tree lies on the disk,
 * no plugin its settings name is loaded, and no installed package is read: what a commit holds decides alone.
 */
export class TreeHost {
  readonly host: ts.CompilerHost;
  private readonly folders = new Set<string>([TREE_ROOT]);
  private readonly paths: ImportPaths;
  private readonly packages: OwnPackages;
  private readonly found = new Map<string, string | null>();

  constructor(
    private readonly typescript: TypeScript,
    private readonly texts: ReadonlyMap<string, string>,
    private readonly library: LibraryFiles,
    private readonly options: ts.CompilerOptions,
  ) {
    for (const file of texts.keys()) {
      for (let folder = path.posix.dirname(file); folder !== '.'; folder = path.posix.dirname(folder)) {
        this.folders.add(`${TREE_ROOT}/${folder}`);
      }
    }
    this.paths = new ImportPaths(typescript, texts);
    this.packages = new OwnPackages(texts);
    this.host = this.compilerHost();
  }

  /** The file of the tree an import leads to; null = none. */
  fileOf(name: string, from: string): string | null {
    const key = `${/^\.{1,2}(\/|$)/.test(name) ? path.posix.dirname(from) : from}\n${name}`;
    const known = this.found.get(key);
    if (known !== undefined) {
      return known;
    }
    const found = this.resolve(name, from);
    this.found.set(key, found);
    return found;
  }

  /** True for an import that must lead into the tree and leads to no file read, tests aside: a connection nobody sees. */
  isLost(name: string, from: string): boolean {
    if (NO_CODE.test(name) || this.fileOf(name, from) !== null) {
      return false;
    }
    if (/^\.{1,2}(\/|$)/.test(name)) {
      return !isTestFile(`${path.posix.join(path.posix.dirname(from), name).replace(/\.[cm]?[jt]sx?$/, '')}.ts`);
    }
    return /^(#|@\/|~\/|\/)/.test(name) || this.packages.placesOf(name) !== null || this.paths.placesOf(name, from).known;
  }

  /** A file of the tree by the compiler's name for it; null for any other. */
  private treeFile(name: string): string | null {
    return name.startsWith(`${TREE_ROOT}/`) ? name.slice(TREE_ROOT.length + 1) : null;
  }

  private text(name: string): string | undefined {
    const own = this.treeFile(name);
    return own === null ? this.library.read(name) : this.texts.get(own);
  }

  private compilerHost(): ts.CompilerHost {
    const { typescript, library } = this;
    const libFolder = `${library.root}/lib`;
    return {
      getSourceFile: (name, options) => {
        const text = this.text(name);
        return text === undefined ? undefined : typescript.createSourceFile(name, text, options, true);
      },
      getDefaultLibFileName: (options) => `${libFolder}/${typescript.getDefaultLibFileName(options)}`,
      getDefaultLibLocation: () => libFolder,
      writeFile: () => undefined,
      getCurrentDirectory: () => TREE_ROOT,
      getCanonicalFileName: (name) => name,
      useCaseSensitiveFileNames: () => true,
      getNewLine: () => '\n',
      fileExists: (name) => (this.treeFile(name) === null ? library.isFile(name) : this.texts.has(this.treeFile(name)!)),
      readFile: (name) => this.text(name),
      directoryExists: (name) => this.folders.has(name.replace(/\/$/, '')),
      getDirectories: () => [],
      realpath: (name) => name,
      resolveModuleNameLiterals: (literals, from) => literals.map(({ text }) => ({ resolvedModule: this.moduleOf(text, from) })),
    };
  }

  private moduleOf(name: string, from: string): ts.ResolvedModuleFull | undefined {
    const source = this.treeFile(from);
    const file = source === null ? null : this.fileOf(name, source);
    return file === null ? undefined : { resolvedFileName: `${TREE_ROOT}/${file}`, extension: extensionOf(file), isExternalLibraryImport: false };
  }

  private resolve(name: string, from: string): string | null {
    const near = this.typescript.resolveModuleName(name, `${TREE_ROOT}/${from}`, this.options, this.host).resolvedModule;
    const file = near === undefined ? null : this.treeFile(near.resolvedFileName);
    if (file !== null || /^\.{1,2}(\/|$)/.test(name)) {
      return file;
    }
    return this.fileAt(this.paths.placesOf(name, from).places) ?? this.fileAt(this.packages.placesOf(name) ?? []);
  }

  private fileAt(places: readonly string[]): string | null {
    for (const place of places) {
      const bare = place.replace(/\.[cm]?[jt]sx?$/, '');
      const found = [place, ...[bare, `${place}/index`].flatMap((start) => CODE_ENDS.map((end) => `${start}${end}`))].find((file) => this.texts.has(file) && CODE_ENDS.includes(path.posix.extname(file)));
      if (found !== undefined) {
        return found;
      }
    }
    return null;
  }
}

const extensionOf = (file: string): string => (file.endsWith('.d.ts') ? '.d.ts' : path.posix.extname(file));
