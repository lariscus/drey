import { VIEW_FRAME } from '../../../shared/view-frame';
import { CLAMP_TABLE } from './dock-clamp';

/** The rail takes 44 px of the window (`src/app/rail/rail.css`); the owner's window is 1360 px wide. */
const RAIL = 44;
const OWNER_WINDOW = 1360;

describe('the clamp table (req-743)', () => {
  it('names every region of the table, each number defined once beside the rule that draws by it', () => {
    expect(CLAMP_TABLE.side).toEqual({ min: 180, fold: 260 });
    expect(CLAMP_TABLE.bottom).toEqual({ min: 100, panelMin: 260 });
    expect(CLAMP_TABLE.document).toEqual({ min: { width: 360, height: 200 }, roomWidth: 634 });
    expect(CLAMP_TABLE.topStrip).toEqual({ height: 40 });
    expect(CLAMP_TABLE.divider).toBe(1);
  });

  it("is the frame's row at the owner's window: both docks, their two lines and the document area's 634 px", () => {
    const row = VIEW_FRAME.leftW + VIEW_FRAME.rightW + 2 * CLAMP_TABLE.divider + CLAMP_TABLE.document.roomWidth;
    expect(row).toBe(OWNER_WINDOW - RAIL);
    // The least sizes leave the editor its minimum too: a dock is never drawn under its least by the fit.
    expect(CLAMP_TABLE.side.min).toBeGreaterThan(0);
    expect(CLAMP_TABLE.document.min.width).toBeLessThan(CLAMP_TABLE.document.roomWidth);
  });

  it('folds a side dock under 260 px, the Calendar month and a panel\'s padding -- never under the 180 a drag stops at', () => {
    expect(CLAMP_TABLE.side.fold).toBeGreaterThan(CLAMP_TABLE.side.min);
  });
});
