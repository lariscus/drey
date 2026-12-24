import { describe, expect, it } from 'vitest';
import { splitSections } from './heading-sections';

describe('splitSections', () => {
  it('finds the headings of a file with Windows line ends, on the same lines', () => {
    const lf = 'intro\n\n# One\nalpha\n\n## Two ##\nbeta\n';
    const sections = splitSections(lf.replace(/\n/g, '\r\n'));
    expect(sections.map((s) => [s.heading, s.line])).toEqual([['', 1], ['One', 3], ['Two', 6]]);
    expect(sections).toEqual(splitSections(lf));
  });
});
