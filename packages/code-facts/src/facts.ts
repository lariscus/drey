/** The facts of one source tree, as they are kept by commit. Plain data: it crosses a process and lies in a file. */

/** Counts up with every change that makes kept facts unreadable or wrong. */
export const FACTS_FORMAT = 4;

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

/** A line of the code, and the exported name it stands in. */
export interface CodePlace {
  readonly file: string;
  readonly line: number;
  /** The name as in `declarations`, without its file; null = code that belongs to no exported name. */
  readonly name: string | null;
  /** The public member as in `Declaration.members`; null = a hidden one, or outside of every member. */
  readonly member: string | null;
}

/** A place that uses a member. */
export interface MemberUse extends CodePlace {
  /** `named`: the function is named without being called here, for example to hand it on. Who calls it then is not known. */
  readonly how: 'call' | 'named';
  /**
   * `<file>::<name>` of the interface or the base class the place speaks to: this member stands behind it somewhere in
   * the code, perhaps not here. Only the file, when the interface has no name. Absent = the member itself is meant.
   */
  readonly through?: string;
}

/** What one side of a channel does: the main process answers and tells, a window asks and hears. */
export type ChannelRole = 'answers' | 'asks' | 'tells' | 'hears';

/** A member of an exported name, as `calls` has it. */
export interface MemberRef {
  /** `<file>::<name>` */
  readonly key: string;
  readonly member: string;
}

export interface ChannelEnd extends CodePlace {
  readonly does: ChannelRole;
  /**
   * The end lies in an object a preload script puts on `window`, and this is the member of its type the window calls:
   * who takes part in the channel are the places that use it. Absent = the code does not say how a window gets here.
   */
  readonly servedBy?: MemberRef;
  /** What answers only hands the question on, to these members. Absent = it does something of its own. */
  readonly answeredBy?: readonly MemberRef[];
}

/** A place that takes part in a channel whose name the code alone does not tell. */
export interface UnknownChannelEnd extends CodePlace {
  /** null = Electron's messaging itself is handed on here. */
  readonly does: ChannelRole | null;
  /** What stands in the place of the name. */
  readonly written: string;
}

/** The channels between processes. */
export interface ChannelFacts {
  /** The kinds of messaging that were looked for. A channel of any other kind is not read. */
  readonly kinds: readonly 'electron-ipc'[];
  readonly named: Readonly<Record<string, readonly ChannelEnd[]>>;
  readonly unknown: readonly UnknownChannelEnd[];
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
  /**
   * By the name of a public member: calls of something with that name whose owner is not known, for example because it
   * comes out of an installed package. `*` = a call whose member is only known at run time.
   */
  readonly calls: Readonly<Record<string, readonly CodePlace[]>>;
  /** `<file>::<name>`: classes with an HTML template, which may call any of their members. No template is read. */
  readonly templates: readonly string[];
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
  /**
   * Who calls which member: `<file>::<name>`, then the member as in its declaration, its own file included. A member that
   * is missing here has no call that was found; `gaps.calls`, `gaps.templates` and `gaps.files` say what may be one.
   * Reading or setting a value is no call. `constructor()` is here also for a class that has none written.
   */
  readonly calls: Readonly<Record<string, Readonly<Record<string, readonly MemberUse[]>>>>;
  readonly channels: ChannelFacts;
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
