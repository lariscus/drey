/**
 * The owner's skills a turn had (ADR-0181): on his turn those he put on the message, on the answer every one whose text
 * the model was given. Pure: both sides of a plugin import it.
 */
export interface ChatSkillMeta {
  readonly name: string;
  readonly vaultId: string;
  /** Vault-relative. */
  readonly path: string;
  /** The text its file had, tried before it was in use. */
  readonly draft?: true;
}

/** The skills a turn's comment holds; a mangled one is left out, and undefined when none is left. */
export function parseSkills(raw: unknown): ChatSkillMeta[] | undefined {
  const skills = (Array.isArray(raw) ? (raw as unknown[]) : []).flatMap((item): ChatSkillMeta[] => {
    const { name, vaultId, path, draft } = (item ?? {}) as Record<string, unknown>;
    const named = [name, vaultId, path].every((part) => typeof part === 'string' && part !== '');
    return named ? [{ name: name as string, vaultId: vaultId as string, path: path as string, ...(draft === true ? { draft: true } : {}) }] : [];
  });
  return skills.length === 0 ? undefined : skills;
}
