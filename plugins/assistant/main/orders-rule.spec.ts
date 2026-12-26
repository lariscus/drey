import { describe, expect, it } from 'vitest';
import { estimateTokens } from '../../../shared/llm';
import { ordersRule } from './orders-rule';
import { systemLayers, type SystemPromptInput } from './system-prompt';

/** What the prompt says of a message with orders in it, and that no other part of it says the opposite. */
const BASE: SystemPromptInput = { mode: 'ask', tools: { vault: { write: 'confirm' } }, document: { path: 'trips/2030.md' }, vaults: [], scopeVaultIds: null, now: new Date(2030, 0, 1) };
const prompt = (over: Partial<SystemPromptInput> = {}): string => systemLayers({ ...BASE, ...over }).map(({ text }) => text).join('\n\n');
const RULE = 'Questions and orders:';
const INTO_THAT_FILE = 'is an order to write it into that file, also when another document is open';

describe('the rule for orders in a message', () => {
  it('rides the owner\'s own message that can change something, with a note open or none', () => {
    for (const text of [prompt(), prompt({ tools: { vault: { write: 'auto' } } }), prompt({ mode: 'answer', document: undefined as never })]) {
      expect(text).toContain(RULE);
      expect(text).toContain(INTO_THAT_FILE);
    }
  });

  it('promises no other file where only the document can be changed, and is absent where nothing can or nobody ordered', () => {
    const own = prompt({ tools: { vault: { write: 'off' } } });
    expect(own).toContain(RULE);
    expect(own).not.toContain(INTO_THAT_FILE);
    expect(own).not.toContain('about another file');
    expect(own).toContain('treat them as read-only reference');
    const { document: _document, ...none } = BASE;
    expect(systemLayers({ ...none, mode: 'answer', tools: { vault: { write: 'off' } } }).find(({ id }) => id === 'orders')?.text).toBe('');
    expect(prompt({ action: 'reply' })).not.toContain(RULE);
    expect(prompt({ action: 'review' })).not.toContain(RULE);
  });

  it('is not contradicted: the attached files are no reason to leave an order undone, and the answer waits for the changes', () => {
    for (const text of [prompt(), prompt({ mode: 'answer', document: undefined as never }), prompt({ document: undefined as never })]) {
      expect(text).not.toMatch(/read-only (reference|context)/);
      expect(text).toContain('you change one only when');
      expect(text).toContain('have made every change he asked for, stop calling tools');
    }
    expect(prompt()).not.toMatch(/answer only, change nothing|either asks a question/);
    expect(prompt()).toContain('say so in one sentence and answer what he asked besides');
    // The answer in a comment thread reaches the document alone, so there the files stay reference.
    expect(prompt({ action: 'reply' })).toContain('treat them as read-only reference');
  });

  it('stays small, and names no tool', () => {
    const text = ordersRule({ document: true, vault: true });
    expect(estimateTokens(text)).toBeLessThanOrEqual(260);
    expect(text).not.toMatch(/vault_|_/);
  });
});
