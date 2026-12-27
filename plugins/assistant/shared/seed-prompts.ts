/**
 * The two prompt files that replaced the removed Action templates (req-481):
 * *Structure note (lossless)* and *Autotag*. They are ordinary prompt files
 * (`parsePrompt` of `shared/skills`: `# Title`, `> description`, the body), written into
 * a vault's prompts folder only when that folder does not exist yet (the
 * owner's choice A, 2026-11-27), so they are one pick away in the composer's
 * `/` menu. This file is their text of record.
 *
 * A prompt body is inserted verbatim (no placeholder substitution), so the
 * old `{{AVAILABLE_TAGS}}` list is gone: the prompts tell the model to use
 * the vault's own tags, which it can look up with the vault tools.
 */

export interface SeedPrompt {
  /** File name inside the prompts folder. */
  readonly file: string;
  readonly text: string;
}

export const STRUCTURE_NOTE_PROMPT = `# Structure note (lossless)
> Headings and lists for a raw note, nothing added or dropped

Transform the attached note into structured Markdown.

This is a lossless formatting task, not a summarization task.

STRICT REQUIREMENTS:

- Preserve all factual information from the source.
- Never add information that is not explicitly contained in the source.
- Never infer missing context.
- Never answer questions found in the source.
- Never interpret the author's intentions.
- Never create decisions, conclusions, tasks, deadlines, or responsibilities unless explicitly stated.
- Keep the original language.
- Correct only obvious spelling or grammar errors.
- Retain uncertainty, open questions, and incomplete information as such.
- Group related statements when this can be done without interpretation.
- Use headings and bullet points only where they improve readability.
- Preserve chronological relationships.

TAGGING:

- Only use tags this vault already uses; never create new tags. Search the vault for them where you can.
- Add a tag only when the note provides direct evidence that it applies.
- If multiple tags could apply and the choice is ambiguous, add none.
- Add person tags only when that person is explicitly mentioned; do not infer a person's identity from context alone.
- Avoid redundant and overly broad tags.

Change the note itself; do not repeat it in your answer. Answer in the note's language.
`;

export const AUTOTAG_PROMPT = `# Autotag
> Tags for the note, from the tags the vault already uses

Suggest 1 to 4 tags for the attached note. Reuse tags this vault already uses where they fit (search the vault for them where you can); otherwise propose new ones: one word, lowercase, no spaces. Never use #task.

Add the tags as \`#tag\` at the end of the section they belong to, and name them in one line, in the note's language.
`;

export const SEED_PROMPTS: readonly SeedPrompt[] = [
  { file: 'structure-note.md', text: STRUCTURE_NOTE_PROMPT },
  { file: 'autotag.md', text: AUTOTAG_PROMPT },
];

/** Plugin-config key: the vaults whose prompts folder was seeded once (never again, even after a delete). */
export const SEEDED_VAULTS_KEY = 'promptsSeeded';

/** One node of `ctx.vault.list()`'s tree, as far as the seed reads it. */
export interface SeedTreeEntry {
  readonly relativePath: string;
  readonly type: 'file' | 'directory';
  readonly children?: readonly unknown[];
}

function cleanDir(dir: string): string {
  return dir.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
}

/** Whether the vault tree holds the folder `dir` (an empty folder counts) or anything inside it. */
export function folderExists(tree: readonly SeedTreeEntry[], dir: string): boolean {
  const folder = cleanDir(dir);
  for (const entry of tree) {
    const at = entry.relativePath.replace(/\\/g, '/');
    if (at === folder || at.startsWith(`${folder}/`)) {
      return true;
    }
    if (entry.type === 'directory' && folderExists((entry.children ?? []) as readonly SeedTreeEntry[], folder)) {
      return true;
    }
  }
  return false;
}

/**
 * The files to write into a vault: all of them when its prompts folder does
 * not exist and the vault was never seeded, else none. Never over an existing
 * file (the folder exists then), never after a deletion (the vault is
 * remembered as seeded).
 */
export function promptsToSeed(
  dir: string,
  exists: boolean,
  alreadySeeded: boolean,
): readonly { path: string; text: string }[] {
  const folder = cleanDir(dir);
  if (exists || alreadySeeded || folder === '') {
    return [];
  }
  return SEED_PROMPTS.map((prompt) => ({ path: `${folder}/${prompt.file}`, text: prompt.text }));
}
