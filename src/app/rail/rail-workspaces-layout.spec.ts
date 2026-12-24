import { clampFirst, revealTile, tilesIn, wheelSteps, workspaceListHeight } from './rail-workspaces-layout';

describe('the list of workspaces in the rail', () => {
  it('shows every tile that has room, whole, and one always', () => {
    expect(tilesIn(12, workspaceListHeight(7))).toBe(7);
    expect(tilesIn(12, workspaceListHeight(7) + 35)).toBe(7);
    expect(tilesIn(12, workspaceListHeight(7) - 1)).toBe(6);
    expect(tilesIn(5, 2000)).toBe(5);
    expect(tilesIn(5, 10)).toBe(1);
    expect(tilesIn(0, 2000)).toBe(0);
    expect(tilesIn(3, Number.POSITIVE_INFINITY)).toBe(3);
  });

  it('never stands past its last tile', () => {
    expect(clampFirst(9, 12, 7)).toBe(5);
    expect(clampFirst(3, 5, 5)).toBe(0);
    expect(clampFirst(-1, 12, 7)).toBe(0);
  });

  it('moves just far enough to show a tile', () => {
    expect(revealTile(2, 4, 3)).toBe(2);
    expect(revealTile(5, 4, 3)).toBe(4);
    expect(revealTile(9, 4, 3)).toBe(7);
  });

  it('turns a notch of the wheel into one tile, and adds up the small steps of a touchpad', () => {
    expect(wheelSteps(100, 0)).toEqual({ tiles: 1, rest: 0 });
    expect(wheelSteps(-120, 5)).toEqual({ tiles: -1, rest: 0 });
    expect(wheelSteps(20, 0)).toEqual({ tiles: 0, rest: 20 });
    expect(wheelSteps(20, 20)).toEqual({ tiles: 1, rest: 4 });
  });
});
