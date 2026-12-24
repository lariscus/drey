import { describe, expect, it } from 'vitest';
import { promptsForQuery, promptsSlashSource } from './prompt-slash';
import type { PromptEntry } from './prompts';

const entry = (title: string, description = ''): PromptEntry => ({
  path: `templates/prompts/${title.toLowerCase()}.md`,
  title,
  description,
  body: `Body of ${title}`,
});
const PROMPTS = [entry('Review', 'Check the note'), entry('Summarize')];

/** req-537: the prompts folder in the composer's `/` menu (the menu itself: the base's `host/slash.spec.ts`). */
describe('promptsForQuery', () => {
  it('lists every prompt for a prefix of "prompts"', () => {
    expect(promptsForQuery(PROMPTS, '')).toHaveLength(2);
    expect(promptsForQuery(PROMPTS, 'Prompt')).toHaveLength(2);
  });

  it('filters by title and description otherwise', () => {
    expect(promptsForQuery(PROMPTS, 'summ').map((p) => p.title)).toEqual(['Summarize']);
    expect(promptsForQuery(PROMPTS, 'the note').map((p) => p.title)).toEqual(['Review']);
    expect(promptsForQuery(PROMPTS, 'nothing')).toEqual([]);
  });
});

describe('the prompts as a slash source (req-881)', () => {
  const items = async (prompts: readonly PromptEntry[], query: string) =>
    promptsSlashSource('Prompts', { load: () => Promise.resolve({ dir: 'templates/prompts', prompts }), emptyLabel: (dir) => `No prompts in ${dir}.` }).items(query, { responderId: 'assistant', conversation: { id: null } });

  it('a row is the title with its description, and fills in the body', async () => {
    expect(await items(PROMPTS, '')).toEqual([
      { label: 'Review', description: 'Check the note', insert: 'Body of Review' },
      { label: 'Summarize', insert: 'Body of Summarize' },
    ]);
  });

  it('names the folder when it holds no prompt, only where prompts are asked for', async () => {
    expect(await items([], 'prompt')).toEqual([{ label: 'No prompts in templates/prompts.' }]);
    expect(await items([], 'summ')).toEqual([]);
  });
});
