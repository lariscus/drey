import { describe, expect, it } from 'vitest';
import { contextChipId } from './context-chips';

describe('contextChipId (review of req-944)', () => {
  it("reads a chip id, never casts one: the base's two and a namespaced plugin chip; the removed Vault chip is none", () => {
    expect(['note', 'selection', 'assistant.web', 'my-plugin.a_b'].map(contextChipId)).toEqual(['note', 'selection', 'assistant.web', 'my-plugin.a_b']);
    expect(['vault', '', 'web', '.web', 'assistant.', 'Assistant.web', 'a b.c', 3, null].map(contextChipId)).toEqual([null, null, null, null, null, null, null, null, null]);
  });
});
