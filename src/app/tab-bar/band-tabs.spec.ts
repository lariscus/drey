import type { OpenDoc } from '../services/editor.service';
import { bandTabs, type BandTabsInput } from './band-tabs';

const doc = (path: string): OpenDoc =>
  ({ path, name: path, key: path, bufferContent: 'text', savedContent: 'text' }) as unknown as OpenDoc;

/** Four documents on the band, the second one active in an aperture of three, nobody writing in a column. */
function input(over: Partial<BandTabsInput> = {}): BandTabsInput {
  return {
    band: ['p1', 'p2', 'p3', 'p4'],
    pathOf: (paneId) => `${paneId}.md`,
    docFor: (path) => doc(path),
    shown: ['p1', 'p2', 'p3'],
    active: 1,
    frame: null,
    ...over,
  };
}

const openOf = (tabs: ReturnType<typeof bandTabs>): string[] => tabs.filter((t) => t.open).map((t) => t.paneId);
const outlined = (tabs: ReturnType<typeof bandTabs>): string[] => tabs.filter((t) => t.outline).map((t) => t.paneId);
const onTheFill = (tabs: ReturnType<typeof bandTabs>): string[] => tabs.filter((t) => t.inView).map((t) => t.paneId);

describe('bandTabs: the open card is the tab of the column he works in (req-796, D-193)', () => {
  it('without a column he works in -- one column, or the caret in a dock -- the active entry\'s tab is the open card, and nothing is outlined', () => {
    const tabs = bandTabs(input());
    expect(openOf(tabs)).toEqual(['p2']);
    expect(outlined(tabs)).toEqual([]);
    expect(tabs.find((t) => t.open)).toMatchObject({ paneId: 'p2', open: true, outline: false, inView: false });
    expect(onTheFill(tabs)).toEqual(['p1', 'p3']); // the neighbours in view
  });

  it('writing in the active entry\'s column: its tab is the open card, outlined', () => {
    const tabs = bandTabs(input({ frame: 'p2' }));
    expect(openOf(tabs)).toEqual(['p2']);
    expect(outlined(tabs)).toEqual(['p2']);
    expect(tabs.find((t) => t.open)).toMatchObject({ open: true, outline: true, inView: false });
  });

  it('writing in a neighbour in view: that tab is the open card, outlined, and the active entry\'s becomes a neighbour on the fill', () => {
    for (const side of ['p1', 'p3']) {
      const tabs = bandTabs(input({ frame: side }));
      expect(openOf(tabs)).toEqual([side]);
      expect(outlined(tabs)).toEqual([side]);
      expect(tabs.find((t) => t.paneId === side)).toMatchObject({ open: true, outline: true, inView: false });
      expect(tabs.find((t) => t.paneId === 'p2')).toMatchObject({ open: false, outline: false, inView: true });
      expect(tabs.map((t) => t.paneId)).toEqual(['p1', 'p2', 'p3', 'p4']); // the band's order, the band unmoved
    }
  });
});
