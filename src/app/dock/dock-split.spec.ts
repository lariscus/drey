import { panelFlex, splitTargetOf, type DockSplitFacts } from './dock-split';

/** A dock of `ids` in this order; `content` are content-high (the Calendar), `hidden` closed or folded. */
function facts(ids: string[], content: string[] = [], hidden: string[] = []): DockSplitFacts {
  return {
    hidden: (id) => hidden.includes(id),
    contentHeight: (id) => content.includes(id),
    nextOpenId: (id) => ids.slice(ids.indexOf(id) + 1).find((next) => !hidden.includes(next)) ?? null,
    flexOf: () => 300,
  };
}

describe('the splitter between two dock panels', () => {
  it('a side dock draws none on the edge of a content-high panel: it has no height to give', () => {
    const dock = facts(['calendar', 'files'], ['calendar']);
    expect(splitTargetOf('left', 'calendar', dock)).toBeNull();
    expect(splitTargetOf('left', 'files', facts(['files', 'calendar'], ['calendar']))).toBeNull();
    expect(panelFlex('left', 'calendar', dock)).toBe('0 0 auto');
  });

  it('the bottom row draws one between side-by-side panels, a content-high one too (req-744)', () => {
    const row = facts(['calendar', 'files', 'outline'], ['calendar'], ['outline']);
    expect(splitTargetOf('bottom', 'calendar', row)).toBe('files');
    expect(splitTargetOf('bottom', 'files', row)).toBeNull();
    expect(panelFlex('bottom', 'calendar', row)).toBe('300 1 0%');
  });

  it('a hidden panel neither gets one nor takes a share', () => {
    const row = facts(['calendar', 'files'], [], ['calendar']);
    expect(splitTargetOf('bottom', 'calendar', row)).toBeNull();
    expect(panelFlex('bottom', 'calendar', row)).toBe('0 0 auto');
  });
});
