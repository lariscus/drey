/**
 * The composer's context chips (req-939, ADR-0133): the chips that switch context providers on. The Vault chip
 * that stood beside them was removed (owner, 2026-12-20): a model reads the vaults through its tools, never through a
 * pre-turn search, and every turn reaches every vault of the workspace in front (its access card decides inside it).
 */

/**
 * The chips of the base's composer that switch context providers (`ContextProvider.chip`). SDK 1.169 (req-944): the
 * base's note and selection chips, and a plugin's own chip (`registerComposerChip`) under its namespaced id.
 */
export type ContextChipId = 'note' | 'selection' | `${string}.${string}`;

/** SDK 1.169: the note chip — the document the conversation is about (`base.document`). */
export const NOTE_CHIP: ContextChipId = 'note';
/** SDK 1.169: the selection chip — the editor's selection riding the next message (`base.selection`). */
export const SELECTION_CHIP: ContextChipId = 'selection';

/** A chip id read from untrusted data: one of the base's, or a namespaced `<plugin id>.<name>` — never cast (review of req-944). */
export function contextChipId(value: unknown): ContextChipId | null {
  const base = [NOTE_CHIP, SELECTION_CHIP].find((chip) => chip === value);
  if (base !== undefined) {
    return base;
  }
  return typeof value === 'string' && /^[a-z0-9-]+\.[A-Za-z0-9._-]+$/.test(value) ? (value as `${string}.${string}`) : null;
}
