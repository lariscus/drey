import { workspaceInitial, workspaceLetters } from './workspace-initials';

describe('workspaceInitial', () => {
  it('takes the first letter or digit', () => {
    expect(workspaceInitial('drey')).toBe('D');
    expect(workspaceInitial('  _2nd')).toBe('2');
    expect(workspaceInitial('Ärger')).toBe('Ä');
    expect(workspaceInitial('***')).toBe('?');
  });
});

describe('workspaceLetters', () => {
  const letters = (...names: (string | [string, string])[]): string[] => {
    const views = names.map((name, i) => (typeof name === 'string' ? { id: `w${i}`, name, icon: '' } : { id: `w${i}`, name: name[0], icon: name[1] }));
    return [...workspaceLetters(views).values()];
  };

  it('is one letter, and two only for those that begin alike', () => {
    expect(letters('Drey', 'Travel blog', 'Tax return', 'Recipes')).toEqual(['D', 'Tr', 'Ta', 'R']);
  });

  it('tells two apart by their words when even two letters are the same', () => {
    expect(letters('Drey', 'Drey crew')).toEqual(['Dr', 'DC']);
  });

  it('leaves one alone whose twin shows an emoji', () => {
    expect(letters('Garden', ['Games', '🎲'])).toEqual(['G', 'G']);
  });
});
