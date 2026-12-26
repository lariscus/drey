// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { placeTooltip } from './tooltip-place';

const WINDOW = { width: 1000, height: 800 };
const TIP = { width: 120, height: 24 };
const box = (left: number, top: number, width: number, height: number): DOMRect =>
  ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top }) as DOMRect;
/** A web page under its toolbar, between two docks. */
const PAGE = box(200, 100, 500, 700);

describe('placeTooltip', () => {
  it('goes below, centred, where nothing covers it', () => {
    expect(placeTooltip(box(400, 70, 24, 24), TIP, WINDOW, [])).toEqual({ left: 352, top: 100 });
  });

  it('goes above a control of the toolbar over a web page', () => {
    expect(placeTooltip(box(670, 70, 24, 24), TIP, WINDOW, [PAGE])).toEqual({ left: 622, top: 40 });
  });

  it('goes above at the lower edge of the window and stays inside its sides', () => {
    expect(placeTooltip(box(980, 770, 20, 20), TIP, WINDOW, [])).toEqual({ left: 876, top: 740 });
  });

  it('moves off a page beside its control when the place above is covered too', () => {
    expect(placeTooltip(box(705, 400, 20, 20), TIP, WINDOW, [PAGE])).toEqual({ left: 700, top: 426 });
    expect(placeTooltip(box(175, 400, 20, 20), TIP, WINDOW, [PAGE])).toEqual({ left: 80, top: 426 });
  });

  it('stays below where nothing is free', () => {
    expect(placeTooltip(box(400, 400, 20, 20), TIP, WINDOW, [box(0, 0, 1000, 800)])).toEqual({ left: 350, top: 426 });
  });
});
