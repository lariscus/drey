import { describe, expect, it } from 'vitest';
import {
  composeLayers,
  composeShipped,
  expandShippedPrompts,
  OWNER_WRITING,
  parseLayerFile,
  PromptLibrary,
  SENIOR_ARCHITECT,
  SHIPPED_PROMPTS,
  shippedPlaceholder,
  withLayeredPrompts,
} from './index';

/** req-843: the senior architect profile is the second shipped default, composed and swapped like the owner rule. */
describe('the shipped defaults (req-843)', () => {
  it('are the owner rule and the senior architect profile, each with a layer file of its id', () => {
    expect(SHIPPED_PROMPTS.map((shipped) => shipped.id)).toEqual(['owner-writing', 'plain-writing', 'senior-architect']);
    expect(SENIOR_ARCHITECT.version).toBe(4);
    for (const line of ['Propose: each point is the decision you would write', 'Name the cost of each decision', 'named seams', 'best practice', 'at the minimum', 'two levels', 'What the repository already has decides', 'docs/architecture/', 'building-blocks/<name>/README.md', 'docs/decisions/', 'after arc42 with C4']) {
      expect(SENIOR_ARCHITECT.text).toContain(line);
    }
    expect(SENIOR_ARCHITECT.text).not.toMatch(/—/);
  });

  it('a prompt file names the profile by {{senior-architect}}; the owner rule keeps {{owner-briefing}}', () => {
    expect(shippedPlaceholder(SENIOR_ARCHITECT)).toBe('{{senior-architect}}');
    expect(expandShippedPrompts('## Architecture review\n\n{{senior-architect}}\n\nOn a run.')).toBe(`## Architecture review\n\n${SENIOR_ARCHITECT.text}\n\nOn a run.`);
    expect(expandShippedPrompts('{{owner-writing}}')).toBe('{{owner-writing}}');
  });

  it('composes every default over the same folders and swaps each one where its bytes ride', async () => {
    const files: Record<string, string> = { 'P/senior-architect.md': 'Prefer boring technology.' };
    const library = new PromptLibrary({ read: async (path) => files[path] ?? null });
    const composed = await composeShipped(library, { personal: 'P', workspace: null });
    expect(composed.map((entry) => entry.id)).toEqual(['owner-writing', 'plain-writing', 'senior-architect']);
    const text = `Rule: ${OWNER_WRITING.text}\n\nProfile: ${SENIOR_ARCHITECT.text}`;
    expect(withLayeredPrompts(text, composed)).toBe(`Rule: ${OWNER_WRITING.text}\n\nProfile: ${SENIOR_ARCHITECT.text}\n\nPrefer boring technology.`);
  });

  it('ignores a composition of no shipped default and leaves a text without the defaults alone', () => {
    const stray = composeLayers({ id: 'other', version: 1, text: 'Other.' }, [{ layer: 'personal', path: 'P/other.md', file: parseLayerFile('More.') }]);
    expect(withLayeredPrompts('Other.', [stray])).toBe('Other.');
    expect(withLayeredPrompts('Nothing here.', [])).toBe('Nothing here.');
  });
});
