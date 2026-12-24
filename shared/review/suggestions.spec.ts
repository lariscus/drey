import { describe, expect, it } from 'vitest';
import { applySuggestion, hunksOf, sectionAt } from './suggestions';

const NOTE = '# Game\n\nTwo levels.\n\n## Sound\n\nA click per hit.\n';

describe('the parts of a suggestion', () => {
  it('finds the changed line runs and the section of a line', () => {
    expect(hunksOf(NOTE, NOTE.replace('Two', 'Three')).map((h) => [NOTE.slice(h.from, h.to), h.line])).toEqual([['Two levels.\n', 3]]);
    expect(sectionAt(NOTE, 7).heading).toBe('Sound');
    expect(sectionAt(NOTE, 3).heading).toBe('Game');
  });

  it('applies a replacement and an insertion', () => {
    const at = { from: NOTE.indexOf('Two'), to: NOTE.indexOf('Two') + 3 };
    const comment = { id: 'x', author: '', timestamp: '', text: '', resolved: false, x_drey_proposed: 'Six' };
    expect(applySuggestion(NOTE, at, comment)).toContain('Six levels.');
    expect(applySuggestion(NOTE, at, { ...comment, x_drey_insert: 'after' })).toContain('TwoSix levels.');
  });
});
