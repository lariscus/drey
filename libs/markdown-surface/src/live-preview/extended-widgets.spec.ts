// @vitest-environment jsdom
import { CALLOUT_ICONS, CALLOUT_TYPES } from '../../../../shared/markdown/callouts';
import { CalloutChevronWidget, CalloutTitleWidget } from './extended-widgets';

describe('CalloutTitleWidget', () => {
  it('draws the family line icon (no emoji) and the label', () => {
    const dom = new CalloutTitleWidget('warning', 'Warning').toDOM();
    const svg = dom.querySelector('svg.lp-callout-icon');
    expect(svg).not.toBeNull();
    expect(svg?.querySelectorAll('path').length).toBe(CALLOUT_ICONS.warning.length);
    expect(dom.querySelector('.lp-callout-label')?.textContent).toBe('Warning');
    expect(dom.textContent).toBe('Warning');
  });

  it('carries the icon only when a custom title follows; a foldable title is a click target', () => {
    const dom = new CalloutTitleWidget('note', null, 'closed').toDOM();
    expect(dom.querySelector('.lp-callout-label')).toBeNull();
    expect(dom.classList.contains('lp-callout-foldable')).toBe(true);
    expect(dom.dataset['fold']).toBe('closed');
  });

  it('every keyword resolves to a family with an icon', () => {
    for (const info of Object.values(CALLOUT_TYPES)) {
      expect(CALLOUT_ICONS[info.family].length).toBeGreaterThan(0);
    }
  });
});

describe('CalloutChevronWidget', () => {
  it('points right while folded and down while open, with an English tooltip', () => {
    const closed = new CalloutChevronWidget('closed').toDOM();
    const open = new CalloutChevronWidget('open').toDOM();
    expect(closed.classList.contains('lp-callout-foldable')).toBe(true);
    expect(closed.title).toBe('Expand');
    expect(open.title).toBe('Collapse');
    expect(closed.querySelector('path')?.getAttribute('d')).toBe('m9 18 6-6-6-6');
    expect(open.querySelector('path')?.getAttribute('d')).toBe('m6 9 6 6 6-6');
  });
});
