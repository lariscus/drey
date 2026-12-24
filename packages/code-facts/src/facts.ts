/** The facts of one source tree, as they are kept by commit. Plain data: it crosses a process and lies in a file. */

/** Counts up with every change that makes kept facts unreadable or wrong. */
export const FACTS_FORMAT = 2;

/** What the program says of kept facts that do not read: they are to be made anew. */
export const KEPT_FACTS_DAMAGED = 'the kept facts cannot be read';

export type DeclarationKind = 'class' | 'interface' | 'type' | 'function' | 'const' | 'enum';

/** What an exported name offers: its public members, each with its shape as text. A leading `?` marks an optional one. */
export interface Declaration {
  readonly kind: DeclarationKind;
  readonly members: Readonly<Record<string, string>>;
}

/** The references from one file into another: at run time, in types only, and a few of the names. */
export interface Edge {
  readonly runtime: number;
  readonly types: number;
  readonly names: readonly string[];
}

/** What code can do beyond computing. */
export type Ability = 'fetch' | 'http' | 'socket' | 'listen' | 'browser' | 'process' | 'watch' | 'write';

export interface PackageFact {
  readonly version: string;
  readonly dev: boolean;
  /** The `package.json` that names it. */
  readonly in: string;
}

/** The keys and the places a format description names. */
export interface FormatFact {
  readonly keys: readonly string[];
  readonly places: readonly string[];
}

export interface DecisionFact {
  readonly status: string;
  /** The text under *Decision*, on one line. */
  readonly decision: string;
}

/** What the documents of a tree fix. */
export interface DocumentFacts {
  readonly formats: Readonly<Record<string, FormatFact>>;
  readonly decisions: Readonly<Record<string, DecisionFact>>;
  /** The files with lint rules, by the id of their content. */
  readonly ruleFiles: Readonly<Record<string, string>>;
  /** The text of the sections on invariants, on one line. */
  readonly invariants: string;
  /** The entries of the list of allowed import cycles. */
  readonly cycles: number;
  /** `docs/architecture/parts-of-code.yaml` as it stands; null = none. */
  readonly parts: string | null;
}

/** What the reading of a tree left out, so that nobody takes a part of it for the whole. */
export interface ReadingGaps {
  /** `<file> > <import>`: imports of the tree's own code that lead to no file read. */
  readonly imports: readonly string[];
  /** `<file>`: its text has mistakes the compiler works around, or an import whose name is only known at run time. */
  readonly files: readonly string[];
  /** `<file>::<name>`: names whose shape could not be read. */
  readonly names: readonly string[];
}

export interface TreeFacts {
  readonly format: typeof FACTS_FORMAT;
  /** The version of the TypeScript that read it. */
  readonly typescript: string;
  /** The product files, by the id of their content. */
  readonly files: Readonly<Record<string, string>>;
  /** `<file>::<name>`. */
  readonly declarations: Readonly<Record<string, Declaration>>;
  /** The files that use an exported name, its own left out. */
  readonly users: Readonly<Record<string, readonly string[]>>;
  /** `<from>><to>`. */
  readonly edges: Readonly<Record<string, Edge>>;
  /** `<file>|<ability>`. */
  readonly abilities: readonly string[];
  readonly packages: Readonly<Record<string, PackageFact>>;
  readonly documents: DocumentFacts;
  readonly gaps: ReadingGaps;
  readonly cost: { readonly ms: number; readonly mb: number };
}

/** The entry of a record out of a project, whose names may be those of any object (`toString`). */
export const own = <T>(record: Readonly<Record<string, T>>, key: string): T | undefined => (Object.hasOwn(record, key) ? record[key] : undefined);

/** The file of a key `<file>::<name>`, and the name. */
export function splitKey(key: string): { readonly file: string; readonly name: string } {
  const at = key.lastIndexOf('::');
  return { file: key.slice(0, at), name: key.slice(at + 2) };
}
