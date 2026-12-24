import type { SlashSource } from '../../../shared/plugin-api/renderer';
import { filterPrompts, type PromptEntry } from './prompts.js';

/**
 * The prompts folder in the composer's `/` menu (req-537; the menu is the base's, `api.conversations.registerSlashSource`,
 * req-881): a pick fills the composer with the prompt's body, nothing is sent.
 */

/** The prompts folder as the prompts source reads it, fresh (the caller caches the file list). */
export interface PromptsLoad {
  load(): Promise<{ readonly dir: string; readonly prompts: readonly PromptEntry[] }>;
  /** The empty state's row, e.g. "No prompts in templates/prompts". */
  emptyLabel(dir: string): string;
}

export const PROMPTS_SLASH_SOURCE = 'assistant.prompts';

/** The prompts a `/word` lists: all for a prefix of `prompts`, else those matching the word. */
export function promptsForQuery(prompts: readonly PromptEntry[], query: string): readonly PromptEntry[] {
  const q = query.toLowerCase();
  return 'prompts'.startsWith(q) ? prompts : filterPrompts(prompts, q);
}

/** The prompts folder as a slash source: a prompt fills the composer; an empty folder is named on a prefix of `prompts`. */
export function promptsSlashSource(label: string, prompts: PromptsLoad): SlashSource {
  return {
    id: PROMPTS_SLASH_SOURCE,
    label,
    order: 50,
    items: async (query) => {
      const { dir, prompts: entries } = await prompts.load();
      if (entries.length === 0) {
        return 'prompts'.startsWith(query.toLowerCase()) ? [{ label: prompts.emptyLabel(dir) }] : [];
      }
      return promptsForQuery(entries, query).map((prompt) => ({
        label: prompt.title,
        ...(prompt.description === '' ? {} : { description: prompt.description }),
        insert: prompt.body,
      }));
    },
  };
}
