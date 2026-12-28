/**
 * The owner's lasting *Always allow* for a tool of an ability that reaches the internet (ADR-0204): kept by the id of the
 * ability and the name of the tool, so a tool that is new, or named anew, is asked about.
 */

const SOURCE = 'ability:';

/** The key in `tools.abilities`. A tool's name has no `/`. */
export const abilityApprovalKey = (ability: string, tool: string): string => `${ability}/${tool}`;

/** The source the approval dialog names in *Always allow*. */
export const abilityApprovalSource = (ability: string, tool: string): string => `${SOURCE}${abilityApprovalKey(ability, tool)}`;

/** The key a source stands for; null: it is another source. */
export const abilityKeyOf = (source: string): string | null => (source.startsWith(SOURCE) ? source.slice(SOURCE.length) : null);

/** `name`: what the owner read when he said so, the plugin's and the tool's, so that he knows it while the plugin is off. */
export interface AbilityApproval {
  readonly approval: 'allow';
  readonly name: string;
}

/** `tools.abilities` as stored; anything but *allow* is no entry. */
export function normalizeAbilityApprovals(raw: unknown): Record<string, AbilityApproval> {
  return typeof raw === 'object' && raw !== null && !Array.isArray(raw)
    ? Object.fromEntries(Object.entries(raw).flatMap(([key, value]) => {
        const { approval, name } = (value ?? {}) as { readonly approval?: unknown; readonly name?: unknown };
        return approval === 'allow' && key.includes('/') ? [[key, { approval, name: typeof name === 'string' && name.trim() !== '' ? name : key }]] : [];
      }))
    : {};
}
