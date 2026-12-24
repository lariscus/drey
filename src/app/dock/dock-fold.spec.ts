import type { ResizeSide } from '../../../shared/ipc-api';
import { VIEW_FRAME } from '../../../shared/view-frame';
import { DOCK_DIVIDER_PX, EDITOR_MIN, type SideWidths } from './dock-fit';
import { EDITOR_ROOM_WIDTH, SIDE_FOLD_PX, planSideWidths } from './dock-fold';

/**
 * The fold rule on the frame's own docks, 320 and 360 (`shared/view-frame.ts`), in a window
 * `width` px wide. The rail takes 44 px of it (`src/app/rail/rail.css`); a drawn dock a line.
 */

const RAIL = 44;

const FRAME: SideWidths = { left: VIEW_FRAME.leftW, right: VIEW_FRAME.rightW };

/** The rule for `docks` in a window `width` px wide, `dragged` being the edge the owner drags. */
function plan(width: number, dragged: ResizeSide, docks: SideWidths = FRAME): SideWidths {
  return planSideWidths(docks, width - RAIL, dragged);
}

const SIDES: readonly ResizeSide[] = ['left', 'right', 'none'];

describe('the fold rule (req-742)', () => {
  it("leaves the document area its 634 px at the owner's window, with both docks at their width", () => {
    expect(1360 - RAIL - 2 * DOCK_DIVIDER_PX - FRAME.left! - FRAME.right!).toBe(EDITOR_ROOM_WIDTH);
    expect(EDITOR_ROOM_WIDTH).toBe(634);
    expect(SIDE_FOLD_PX).toBe(260);
    for (const dragged of SIDES) {
      expect(plan(1360, dragged)).toEqual({ left: 320, right: 360 });
      expect(plan(2400, dragged)).toEqual({ left: 320, right: 360 }); // no cap of its own
    }
  });

  it('narrowed from the left: the right dock gives way and folds under 1260; the left keeps its width and folds under 999', () => {
    // The editor keeps its 634 px and the left dock its 320: the right dock takes what is left.
    expect(plan(1300, 'left')).toEqual({ left: 320, right: 300 });
    expect(plan(1260, 'left')).toEqual({ left: 320, right: 260 });
    expect(plan(1259, 'left')).toEqual({ left: 320, right: null });
    // Under 260 it is not worth drawing: the editor takes what the right dock had, down to its 634 px ...
    expect(plan(1100, 'left')).toEqual({ left: 320, right: null });
    expect(plan(999, 'left')).toEqual({ left: 320, right: null });
    // ... and when that is not enough either, the dock on the dragged side folds too.
    expect(plan(998, 'left')).toEqual({ left: null, right: null });
    expect(plan(700, 'left')).toEqual({ left: null, right: null });
  });

  it('narrowed from the right: the left dock folds under 1300 and the right under 1039', () => {
    expect(plan(1300, 'right')).toEqual({ left: 260, right: 360 });
    expect(plan(1299, 'right')).toEqual({ left: null, right: 360 });
    expect(plan(1100, 'right')).toEqual({ left: null, right: 360 });
    expect(plan(1039, 'right')).toEqual({ left: null, right: 360 });
    expect(plan(1038, 'right')).toEqual({ left: null, right: null });
  });

  it('with no dragged side -- both edges at once, or the system -- the right dock folds first: the fallback', () => {
    expect(plan(1259, 'none')).toEqual(plan(1259, 'left'));
    expect(plan(998, 'none')).toEqual(plan(998, 'left'));
    // Not the order of a drag from the right, which folds the left dock under 1300.
    expect(plan(1299, 'none')).toEqual({ left: 320, right: 299 });
    expect(plan(1299, 'right')).toEqual({ left: null, right: 360 });
  });

  it('at every width draws a dock at no more than its width and never under 260, and keeps the editor its minimum', () => {
    for (const dragged of SIDES) {
      for (let width = 1360; width >= 404; width--) {
        const docks = plan(width, dragged);
        const drawn = [docks.left, docks.right].filter((w): w is number => w !== null);
        const editor = width - RAIL - drawn.length * DOCK_DIVIDER_PX - drawn.reduce((sum, w) => sum + w, 0);
        for (const w of drawn) {
          expect(w, `${dragged} at ${width}`).toBeGreaterThanOrEqual(SIDE_FOLD_PX);
        }
        expect(docks.left ?? 0).toBeLessThanOrEqual(320);
        expect(docks.right ?? 0).toBeLessThanOrEqual(360);
        expect(editor, `${dragged} at ${width}`).toBeGreaterThanOrEqual(EDITOR_MIN.width);
      }
    }
  });

  describe('a view of his own', () => {
    it('keeps a hand-folded dock out of it, the other one following the rule by its side', () => {
      // The right dock folded by hand: the left one is on the dragged side. It keeps its width, and folds under 999.
      const rightHandFolded: SideWidths = { left: 320, right: null };
      expect(plan(1300, 'left', rightHandFolded)).toEqual({ left: 320, right: null });
      expect(plan(999, 'left', rightHandFolded)).toEqual({ left: 320, right: null });
      expect(plan(998, 'left', rightHandFolded)).toEqual({ left: null, right: null });

      // The left dock folded by hand: the right one is opposite the dragged left edge. It gives way, and folds under 939.
      const leftHandFolded: SideWidths = { left: null, right: 360 };
      expect(plan(1360, 'left', leftHandFolded)).toEqual({ left: null, right: 360 });
      expect(plan(1039, 'left', leftHandFolded)).toEqual({ left: null, right: 360 });
      expect(plan(939, 'left', leftHandFolded)).toEqual({ left: null, right: 260 });
      expect(plan(938, 'left', leftHandFolded)).toEqual({ left: null, right: null });
    });

    it("keeps for the editor what the view's docks leave it at the owner's window, at least its minimum", () => {
      // Docks he dragged wider than the frame's: the editor has 360 at 1360 by his doing, and the rule keeps that.
      const wide: SideWidths = { left: 594, right: 360 };
      expect(plan(1360, 'left', wide)).toEqual({ left: 594, right: 360 });
      expect(plan(1300, 'left', wide)).toEqual({ left: 594, right: 300 });
      expect(plan(1259, 'left', wide)).toEqual({ left: 594, right: null });
      expect(plan(999, 'left', wide)).toEqual({ left: 594, right: null });
      expect(plan(998, 'left', wide)).toEqual({ left: null, right: null });

      // Docks he dragged narrower: the editor has 814 at 1360, and keeps 634 while they give way.
      const narrow: SideWidths = { left: 250, right: 250 };
      expect(plan(1360, 'left', narrow)).toEqual({ left: 250, right: 250 });
      expect(plan(1180, 'left', narrow)).toEqual({ left: 250, right: 250 });
      expect(plan(1179, 'left', narrow)).toEqual({ left: 250, right: null });
    });

    it('folds a dock he made narrower than 260 only once the window has not its own width for it', () => {
      const thin: SideWidths = { left: 320, right: 200 };
      expect(plan(1360, 'left', thin)).toEqual({ left: 320, right: 200 });
      expect(plan(1200, 'left', thin)).toEqual({ left: 320, right: 200 });
      expect(plan(1199, 'left', thin)).toEqual({ left: 320, right: null });
    });
  });
});
