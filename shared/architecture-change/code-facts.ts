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
}

export interface ExportedName {
  readonly name: string;
  readonly file: string;
  /** Its public members. */
  readonly members: readonly string[];
  /** Those that are private or protected. */
  readonly hidden?: readonly string[];
  /** The other files that use the name. */
  readonly users: readonly string[];
}

export interface KnownDecision {
  /** `ADR-0060` */
  readonly id: string;
  readonly path: string;
  readonly status: string;
}

/** The facts, or why there are none. */
export type CodeReading = CodeFacts | { readonly unread: string };
