/** `stop` asks the owner, `list` is told, `silent` is neither. */
export type ChangeLevel = 'stop' | 'list' | 'silent';

/** Every kind of fact about a change of the code; a rule names one of them. */
export const ARCHITECTURE_FACTS = [
  'new-part', 'part-gone', 'part-edge', 'part-edge-types', 'region-edge', 'helper-edge', 'new-region',
  'broken-shared-interface', 'broken-interface', 'grown-interface', 'interface-between-parts', 'new-interface', 'new-data',
  'named-component', 'component-cluster', 'new-component', 'shared-component-gone', 'component-gone',
  'new-network', 'new-program', 'watches-folders', 'ability-again', 'first-write',
  'format-gone', 'format-place', 'format-key', 'new-package', 'new-dev-package', 'package-gone',
  'guard-shape', 'guard-inside', 'new-decision', 'decision-only', 'decision-text', 'fixed-rule', 'lint-rule',
] as const;
export type ArchitectureFactId = (typeof ARCHITECTURE_FACTS)[number];

/** One fact of a change, with the level it has by default. */
export interface ArchitectureFact {
  readonly fact: ArchitectureFactId;
  readonly part: string;
  readonly region: string;
  /** What it is about: a class, an edge, a key. */
  readonly name: string;
  /** Where to look, or what exactly differs; '' = the name says it. */
  readonly detail: string;
  readonly level: ChangeLevel;
  /** Other parts that use an interface, or the components of a cluster; absent = not a counted fact. */
  readonly count?: number;
  /** The file it was seen in; absent = it is about more than one. */
  readonly file?: string;
  /** For an edge: every import that crosses it, `<file> > <file>`. */
  readonly uses?: readonly string[];
}

/** One rule of the owner over the level of a fact. */
export interface ArchitectureRule {
  readonly fact: ArchitectureFactId;
  /** A part, a region or a glob over them. */
  readonly where: string;
  readonly level: ChangeLevel;
  /** `YYYY-MM-DD`. */
  readonly since: string;
  readonly because: string;
  /** Only from this count on; absent = always. */
  readonly atLeast?: number;
}
