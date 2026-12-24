import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BrowserWindow, Rectangle } from 'electron';

/**
 * The watcher of `electron/resize-side.ts` (req-742), driven through a fake window whose bounds
 * and maximized state a test sets before it emits the event main would hear.
 */

const electron = vi.hoisted(() => ({ displayOf: vi.fn<(bounds: Rectangle) => number>() }));

vi.mock('electron', () => ({
  screen: { getDisplayMatching: (bounds: Rectangle): { id: number } => ({ id: electron.displayOf(bounds) }) },
}));

import { draggedSide, watchResizeSide } from './resize-side';
import type { ResizeSide } from '../shared/ipc-api';

/** The owner's window, 1360 x 860, somewhere on a screen. */
const START: Rectangle = { x: 100, y: 50, width: 1360, height: 860 };

interface FakeWindow {
  /** Moves and resizes the window to what changed in `bounds`; `maximized` when given. */
  set(bounds: Partial<Rectangle>, maximized?: boolean): void;
  emit(event: 'will-resize' | 'resize' | 'move'): void;
  /** The same window as the watcher sees it. */
  as: BrowserWindow;
}

function fakeWindow(start: Rectangle): FakeWindow {
  let bounds = start;
  let maximized = false;
  const listeners = new Map<string, () => void>();
  const as = {
    getBounds: (): Rectangle => bounds,
    isMaximized: (): boolean => maximized,
    on: (event: string, listener: () => void): void => {
      listeners.set(event, listener);
    },
  };
  return {
    set: (next, isMaximized = maximized): void => {
      bounds = { ...bounds, ...next };
      maximized = isMaximized;
    },
    emit: (event): void => listeners.get(event)?.(),
    as: as as unknown as BrowserWindow,
  };
}

/** A window that reports what it is told, on one screen. */
function watched(start: Rectangle = START): { win: FakeWindow; reported: ResizeSide[] } {
  const win = fakeWindow(start);
  const reported: ResizeSide[] = [];
  watchResizeSide(win.as, (side) => reported.push(side));
  return { win, reported };
}

describe('the edge a resize step moved (req-742)', () => {
  it('is the left edge when x and width moved alike and the right edge stayed', () => {
    expect(draggedSide(START, { ...START, x: 140, width: 1320 })).toBe('left');
    // A step of one pixel is a drag too.
    expect(draggedSide(START, { ...START, x: 101, width: 1359 })).toBe('left');
  });

  it('is the right edge when width moved and x stayed', () => {
    expect(draggedSide(START, { ...START, width: 1200 })).toBe('right');
    // Widening by the right edge counts as little as narrowing does.
    expect(draggedSide(START, { ...START, width: 1500 })).toBe('right');
  });

  it('is the side of a corner: its height moving with its width is no sign of the system', () => {
    expect(draggedSide(START, { x: 160, y: 80, width: 1300, height: 830 })).toBe('left');
    expect(draggedSide(START, { x: 100, y: 80, width: 1200, height: 830 })).toBe('right');
  });

  it('is none when both edges moved, and when neither did', () => {
    expect(draggedSide(START, { ...START, x: 200, width: 1000 })).toBe('none');
    expect(draggedSide(START, { ...START, x: -40, width: 1440 })).toBe('none');
    expect(draggedSide(START, START)).toBe('none');
    // The bottom edge: a height without a vertical edge.
    expect(draggedSide(START, { ...START, height: 600 })).toBe('none');
  });
});

describe('watchResizeSide', () => {
  beforeEach(() => {
    electron.displayOf.mockReset();
    electron.displayOf.mockReturnValue(1);
  });

  /** Drags the left edge inwards step by step, as main hears it: `will-resize`, then `resize`. */
  function dragLeftEdge(win: FakeWindow, steps: number[]): void {
    for (const x of steps) {
      win.emit('will-resize');
      win.set({ x, width: START.width - (x - START.x) });
      win.emit('resize');
    }
  }

  it('reports the left edge at every step of a drag of it', () => {
    const { win, reported } = watched();
    dragLeftEdge(win, [120, 180, 260]);
    expect(reported).toEqual(['left', 'left', 'left']);
  });

  it('reports the right edge at every step of a drag of it, narrowing or widening', () => {
    const { win, reported } = watched();
    for (const width of [1300, 1250, 1400]) {
      win.emit('will-resize');
      win.set({ width });
      win.emit('resize');
    }
    expect(reported).toEqual(['right', 'right', 'right']);
  });

  it('takes a corner for its side', () => {
    const { win, reported } = watched();
    win.emit('will-resize');
    win.set({ x: 160, y: 80, width: 1300, height: 830 });
    win.emit('resize');
    expect(reported).toEqual(['left']);
  });

  it('reports none while both edges move, announced or not', () => {
    const { win, reported } = watched();
    win.emit('will-resize');
    win.set({ x: 200, width: 1000 });
    win.emit('resize');
    win.set({ x: 260, width: 900 });
    win.emit('resize');
    expect(reported).toEqual(['none', 'none']);
  });

  it('says nothing over a move, and none when the window changes screens', () => {
    const { win, reported } = watched();
    win.set({ x: 400, y: 200 });
    win.emit('move');
    expect(reported).toEqual([]);

    // The second screen begins at x = 2000.
    electron.displayOf.mockImplementation((bounds) => (bounds.x >= 2000 ? 2 : 1));
    win.set({ x: 2100, y: 200 });
    win.emit('move');
    expect(reported).toEqual(['none']);
  });

  it('reports a maximize and the restore as none, although one edge moved only', () => {
    // Flush at the screen's left edge: maximizing moves the right edge alone.
    const { win, reported } = watched({ x: -8, y: 0, width: 1000, height: 700 });
    win.set({ width: 1936, height: 1048 }, true);
    win.emit('resize');
    win.set({ width: 1000, height: 700 }, false);
    win.emit('resize');
    expect(reported).toEqual(['none', 'none']);
  });

  it('reports a snap as none once the platform has announced a drag, although one edge moved only', () => {
    const flush: Rectangle = { x: -8, y: 0, width: 1000, height: 700 };
    const { win, reported } = watched(flush);
    dragLeftEdge(win, [32]);
    reported.length = 0;

    // Win + Left on a window that sits flush at the screen's left edge: x stays, the width goes.
    win.set({ x: -8, y: 0, width: 968, height: 1048 });
    win.emit('resize');
    expect(reported).toEqual(['none']);
  });

  it('reads an unannounced resize from its bounds until the platform has announced a drag', () => {
    const { win, reported } = watched();
    // Linux, where nothing announces a drag.
    win.set({ width: 1200 });
    win.emit('resize');
    expect(reported).toEqual(['right']);
  });

  it('reads an announced step from its bounds after an unannounced one', () => {
    const { win, reported } = watched();
    // The bottom edge: neither vertical edge moved.
    win.set({ height: 600 });
    win.emit('resize');
    dragLeftEdge(win, [260]);
    expect(reported).toEqual(['none', 'left']);
  });
});
