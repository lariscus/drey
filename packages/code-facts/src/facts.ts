/** The facts of one source tree, as they are kept by commit. Plain data: it crosses a process and lies in a file. */

/** Counts up with every change that makes kept facts unreadable or wrong. */
export const FACTS_FORMAT = 13;

/** What the program says of kept facts that do not read: they are to be made anew. */
export const KEPT_FACTS_DAMAGED = 'the kept facts cannot be read';

export type DeclarationKind = 'class' | 'interface' | 'type' | 'function' | 'const' | 'enum';

/** What an exported name offers: its public members, each with its shape as text. A leading `?` marks an optional one. */
export interface Declaration {
  readonly kind: DeclarationKind;
  readonly members: Readonly<Record<string, string>>;
  /** Of an interface or a type: it only holds values, and nothing in it can be called. */
  readonly isData?: true;
}

/**
 * The references from one file into another: at run time, in types only, and a few of the names. A field or a method that
 * is reached through a value counts as one in types: the file needs nothing of the other one to run.
 */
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
  /** Where `member` is null: the hidden member the line stands in, or for code of no exported name the function or class of its file. */
  readonly inside?: string;
  /** The file `name` is declared in, where that is another one: a method in Go or a piece of a C# class can lie apart from its type. */
  readonly home?: string;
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
  /**
   * The function was handed in, and this is the name the place knows it by: a member of `through`, or a parameter of it.
   * What was handed in may be a function that only calls the member.
   */
  readonly handedAs?: string;
  /** So many different classes or functions can be the one that is called here; absent = only this one. */
  readonly oneOf?: number;
}

/** Where a member of a class, or a helper of a function, is written. */
export interface MemberPlace {
  /** The file it lies in, where that is not the one of its class. */
  readonly file?: string;
  readonly line: number;
  /** How many lines it has. */
  readonly lines: number;
  /** Private or protected: no other component can name it. */
  readonly hidden?: true;
  /** `method`: a function. `work`: a constructor, an accessor or a field that runs code. Absent = it only holds a value. */
  readonly does?: 'method' | 'work';
  /** The first sentence of the comment above it. */
  readonly says?: string;
  /** The members of the same class, or the helpers of the same function, it calls: each with the line of the first call. */
  readonly calls?: Readonly<Record<string, number>>;
}

/** Where an exported name is written. */
export interface DeclarationPlace {
  readonly line: number;
  /** How many lines it has. */
  readonly lines: number;
  /** The first sentence of the comment above it. */
  readonly says?: string;
  /**
   * Of a class: all its members, the hidden ones included. Of a function: the functions its file keeps to itself, as far
   * as it comes to them.
   */
  readonly members?: Readonly<Record<string, MemberPlace>>;
  /** Of a function: the ones of `members` it calls itself, each with the line of the first call. */
  readonly calls?: Readonly<Record<string, number>>;
}

/** A member that calls the functions others have handed over to be called back. */
export interface Listening extends MemberRef {
  /** The member they are handed to, with the property it lies in: `save.onNoteSaved`. */
  readonly by: string;
  /** Where that is done. */
  readonly places: readonly CodePlace[];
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
  /** Every answer comes from these members, but for a fixed one. Absent = it is put together where the channel is answered. */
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

/** An import of the tree's own code that leads to no file read. */
export interface ImportGap {
  readonly file: string;
  /** What is imported, as it is written; of a computed one the code that makes the name. */
  readonly name: string;
  /** The file nobody read, or the place where it would have to be; '' = not known. */
  readonly to: string;
  /** The name is only known at run time. */
  readonly computed?: true;
}

/** What the reading of a tree left out, so that nobody takes a part of it for the whole. */
export interface ReadingGaps {
  /** One for each place, so that a second one of the same text counts. */
  readonly imports: readonly ImportGap[];
  /** `<file>`: its text has mistakes the compiler works around, it is for another system than the one that is read, `#if` hides a part of it, or its reader did not get through. */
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
  /** By a language of the tree: the facts nobody looks for in it. That they say nothing of its files means nothing. */
  readonly notSought: Readonly<Record<string, readonly NotSought[]>>;
}

/** Facts that only the reader of TypeScript gives. */
export type NotSought = 'abilities' | 'channels' | 'hiddenCalls' | 'listening' | 'packages';

export interface TreeFacts {
  readonly format: typeof FACTS_FORMAT;
  /** The version of the TypeScript that read its TypeScript and JavaScript. */
  readonly typescript: string;
  /** The product files, by the id of their content. */
  readonly files: Readonly<Record<string, string>>;
  /** How many lines each of them has. */
  readonly lines: Readonly<Record<string, number>>;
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
  /**
   * The same for hidden members, but only the calls that reach one because its class handed it over, as in
   * `keep({ leave: () => this.leave() })`. Nobody else can name it.
   */
  readonly hiddenCalls: TreeFacts['calls'];
  /** By the key of `declarations`. */
  readonly places: Readonly<Record<string, DeclarationPlace>>;
  /** Who calls back, and whom. */
  readonly listening: readonly Listening[];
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

/** `<file>::<name>` of the exported name a place stands in; null = it stands in none. */
export const keyOfPlace = ({ file, home, name }: Pick<CodePlace, 'file' | 'home' | 'name'>): string | null => (name === null ? null : `${home ?? file}::${name}`);

/** The file of a key `<file>::<name>`, and the name. */
export function splitKey(key: string): { readonly file: string; readonly name: string } {
  const at = key.lastIndexOf('::');
  return { file: key.slice(0, at), name: key.slice(at + 2) };
}
