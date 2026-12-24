import { parseViewFacts } from './view-facts';

const FACTS = {
  panels: [{ id: 'files', title: 'Files' }],
  kinds: ['diff'],
  side: { min: 180 },
  bottom: { min: 100, max: 500, panelMin: 260 },
  columns: 3,
};

describe('parseViewFacts (D-267)', () => {
  it('takes the facts as the window sent them, and only their own fields', () => {
    expect(parseViewFacts(FACTS)).toEqual(FACTS);
    expect(parseViewFacts({ ...FACTS, other: 1, panels: [{ id: 'files', title: 'Files', icon: 'x' }] })).toEqual(FACTS);
  });

  it('reads anything malformed as no facts', () => {
    for (const bad of [undefined, null, [], 'x', {}, { ...FACTS, panels: [{ id: 4 }] }, { ...FACTS, kinds: [1] }, { ...FACTS, side: {} }, { ...FACTS, bottom: { min: 1 } }, { ...FACTS, columns: '3' }]) {
      expect(parseViewFacts(bad)).toBeUndefined();
    }
  });
});
