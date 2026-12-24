import { describe, expect, it } from 'vitest';
import { nameKeyOf, sourceKeyOf } from './default-prompts';

describe('the Default prompts rows (req-847)', () => {
  it('names where the text comes from, in the order Drey composes it', () => {
    expect(sourceKeyOf([])).toBe('default');
    expect(sourceKeyOf([{ layer: 'personal', mode: 'add' }])).toBe('default_personal');
    expect(sourceKeyOf([{ layer: 'workspace', mode: 'add' }])).toBe('default_workspace');
    expect(sourceKeyOf([{ layer: 'personal', mode: 'add' }, { layer: 'workspace', mode: 'add' }])).toBe('default_both');
  });

  it('a replacement drops what stood before it; a later addition stays named', () => {
    expect(sourceKeyOf([{ layer: 'personal', mode: 'replace' }])).toBe('replaced_personal');
    expect(sourceKeyOf([{ layer: 'personal', mode: 'replace' }, { layer: 'workspace', mode: 'add' }])).toBe('replaced_personal_workspace');
    expect(sourceKeyOf([{ layer: 'personal', mode: 'add' }, { layer: 'workspace', mode: 'replace' }])).toBe('replaced_workspace');
  });

  it('names the two shipped defaults and nothing else', () => {
    expect(nameKeyOf('owner-writing')).toBe('assistant.default_prompts.name.owner_writing');
    expect(nameKeyOf('senior-architect')).toBe('assistant.default_prompts.name.senior_architect');
    expect(nameKeyOf('plain-writing')).toBe('assistant.default_prompts.name.plain_writing');
    expect(nameKeyOf('later')).toBeNull();
  });
});
