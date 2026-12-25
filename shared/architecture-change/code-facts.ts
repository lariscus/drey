/**
 * What the check of a change has to know of the code, as plain data. `changeFactsOf` of `packages/code-facts` fills it:
 * the check reads no file and starts nothing.
 */
export interface CodeFacts {
  /** A name that several files export stands there once for each. */
  readonly names: readonly ExportedName[];
  readonly decisions: readonly KnownDecision[];
  /** What the reading left out, each as a path or in a few words; empty when nothing is missing. */
  readonly leftOut: readonly string[];
  /** By the name that is called, `*` for one that is only known at run time: calls nobody could place. */
  readonly unsure?: Readonly<Record<string, readonly CodeSpot[]>>;
}

/** A line of the code, and the exported name it stands in; null = in none. */
export interface CodeSpot {
  readonly file: string;
  readonly line: number;
  readonly name: string | null;
}

/** An exported name that calls something; null = the file has several, and nothing says for which the call is made. */
export type CodeCaller = Pick<CodeSpot, 'file' | 'name'>;

export interface ExportedName {
  readonly name: string;
  readonly file: string;
  /** Its public members. */
  readonly members: readonly string[];
  /** Those that are private or protected. */
  readonly hidden?: readonly string[];
  /** The other files that use the name. */
  readonly users: readonly string[];
  /** By member: those of them that use it for sure. `()` = they call the function itself, `constructor()` = they make one of the class. */
  readonly memberUsers?: Readonly<Record<string, readonly string[]>>;
  /** By member, as `memberUsers`: the components that use it. */
  readonly callers?: Readonly<Record<string, readonly CodeCaller[]>>;
  /** It can have more members than are listed: it takes some over, or its type is not written out. */
  readonly isOpen?: true;
  readonly isFunction?: true;
  /** What the project calls the part its file belongs to (`docs/architecture/parts-of-code.yaml`); absent = it names none. */
  readonly part?: string;
}

export interface KnownDecision {
  /** `ADR-0060` */
  readonly id: string;
  readonly path: string;
  readonly status: string;
}

/** The facts, or why there are none. */
export type CodeReading = CodeFacts | { readonly unread: string };
