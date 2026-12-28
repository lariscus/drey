/**
 * A folder in the Agent Plugins form (agent-plugins.org), as Drey uses it: its skills and its tool servers. This is the
 * only place that knows the form; everything behind it works with what stands here.
 */

/** A tool server as its entry has it; `${PLUGIN_ROOT}` and `${PLUGIN_DATA}` are still in it. */
export type PackageServer = { readonly name: string } & (
  | { readonly kind: 'stdio'; readonly command: string; readonly args: readonly string[]; readonly env: Readonly<Record<string, string>>; readonly cwd: string }
  | { readonly kind: 'http'; readonly url: string; readonly headers: Readonly<Record<string, string>> }
);

export interface PackageSkill {
  /** Within the package: `skills/<folder>/SKILL.md`. */
  readonly path: string;
  readonly text: string;
}

/**
 * Why a part, or the whole package, is not used. `form`: it does not keep to the form. `version`: another version of
 * the form. `transport`: a way to reach a server that Drey does not speak. `outside`: a link leads out of the package.
 * `no-description`: nothing says what the skill is for. `too-long`: more than a model can read of a skill.
 * `hidden-signs`: it holds signs no view shows. `renamed`: the folder holds a package of another name by now. `not-run`: programs started at events, which Drey does not start.
 */
export type PackageReason = 'missing' | 'unreadable' | 'form' | 'version' | 'transport' | 'outside' | 'no-description' | 'too-long' | 'hidden-signs' | 'renamed' | 'unknown-field' | 'not-run';

export interface PackageFinding {
  /** The file or the entry, with the field where one is meant: `mcp.json: notes.command`. */
  readonly at: string;
  readonly reason: PackageReason;
}

export interface PackageHead {
  readonly name: string;
  /** What it is called in Drey: its `displayName`, else its name. */
  readonly title: string;
  readonly version?: string;
  readonly description?: string;
}

export interface PackageContent extends PackageHead {
  readonly skills: readonly PackageSkill[];
  readonly servers: readonly PackageServer[];
}

/** `V`: what was read; a refusal names one finding. */
export type Reading<V> = { readonly kind: 'read'; readonly value: V; readonly findings: readonly PackageFinding[] } | { readonly kind: 'refused'; readonly finding: PackageFinding };

export type PackageReading = Reading<PackageContent>;

export const refused = (at: string, reason: PackageReason): { readonly kind: 'refused'; readonly finding: PackageFinding } => ({ kind: 'refused', finding: { at, reason } });
