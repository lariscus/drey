/**
 * The shipped default prompts more than one host uses (req-842): each with its id, which is
 * also its layer file's name (`<id>.md`), and a version that rises with every change of its text, so a
 * replacement that names an older version gives the owner a notice. Prompt text.
 */
export interface ShippedPrompt {
  readonly id: string;
  readonly version: number;
  readonly text: string;
}

/** The layer file of a prompt id. */
export function promptFileName(id: string): string {
  return `${id}.md`;
}
