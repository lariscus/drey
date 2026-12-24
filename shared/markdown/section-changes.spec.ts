import { describe, expect, it } from 'vitest';
import { SECTION_CHANGES_MAX_CHARS, sectionChangesBlock } from './section-changes';

const BEFORE = ['# Nuts', '', 'A game.', '', '## Goals', '', 'One level.', 'Three power-ups.', '', '## Risks', '', 'Scope.', ''].join('\n');

describe('sectionChangesBlock', () => {
  it('is null when nothing changed, line endings included', () => {
    expect(sectionChangesBlock('c.md', BEFORE, BEFORE)).toBeNull();
    expect(sectionChangesBlock('c.md', BEFORE, BEFORE.replace(/\n/g, '\r\n'))).toBeNull();
  });

  it('labels a changed section by its heading and shows only the changed lines with context', () => {
    const after = BEFORE.replace('One level.', 'Three levels.');
    const block = sectionChangesBlock('c.md', BEFORE, after) ?? '';
    expect(block).toContain('CHANGES SINCE YOUR LAST TURN (c.md)');
    expect(block).toContain('## Goals — changed');
    expect(block).toContain('-One level.');
    expect(block).toContain('+Three levels.');
    expect(block).toContain(' Three power-ups.');
    expect(block).not.toContain('## Risks');
    expect(block).not.toContain('Scope.');
  });

  it('names new and removed sections', () => {
    const after = BEFORE.replace('## Risks\n\nScope.\n', '## Sound\n\nForest ambience.\n');
    const block = sectionChangesBlock('c.md', BEFORE, after) ?? '';
    expect(block).toContain('## Sound — new');
    expect(block).toContain('+Forest ambience.');
    expect(block).toContain('## Risks — removed');
    expect(block).toContain('-Scope.');
  });

  it('labels a change above the first section', () => {
    const block = sectionChangesBlock('c.md', BEFORE, BEFORE.replace('A game.', 'A delivery game.')) ?? '';
    expect(block).toContain('(before the first heading) — changed');
  });

  it('falls back to the list of changed sections when the diff is too long', () => {
    const long = Array.from({ length: 400 }, (_, i) => `Line number ${i} of a long rewrite.`).join('\n');
    const block = sectionChangesBlock('c.md', BEFORE, BEFORE.replace('One level.', long)) ?? '';
    expect(block.length).toBeLessThan(SECTION_CHANGES_MAX_CHARS);
    expect(block).toContain('Too much changed');
    expect(block).toContain('- ## Goals — changed');
  });

  it('fences a diff that holds backticks with a longer fence', () => {
    const block = sectionChangesBlock('c.md', BEFORE, BEFORE.replace('One level.', '```js\nx()\n```')) ?? '';
    expect(block).toContain('````diff');
  });
});
