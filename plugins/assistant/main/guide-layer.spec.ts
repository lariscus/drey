import { describe, expect, it } from 'vitest';
import { guideLayer } from './guide-layer';

/** The rule names only what a guide is there for (ADR-0175). */
const ruleFor = (...ids: string[]): string => /Read the matching guide (.*?): do not/.exec(guideLayer(ids.map((id) => ({ id, when: 'x' }))))?.[1] ?? '';

describe('the rule when to read a guide', () => {
  it('speaks of tags, tasks and Drey as far as their guides are there', () => {
    const aboutDrey = 'before you answer a question about Drey or about what you can do in it';
    expect(ruleFor('drey', 'manual', 'tags', 'tasks')).toBe(`before you write or change a #tag or a task, and ${aboutDrey}`);
    expect(ruleFor('drey', 'manual', 'tasks')).toBe(`before you write or change a task, and ${aboutDrey}`);
    expect(ruleFor('drey')).toBe(aboutDrey);
    expect(ruleFor('tags')).toBe('before you write or change a #tag');
    expect(ruleFor('other')).toBe('before you do what its line names');
    expect(guideLayer([])).toBe('');
  });
});
