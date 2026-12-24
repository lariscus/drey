import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BASE_HOST, BASE_SEARCH, dockPanels, shippedSwitchedOn } from '../test-support/look/dock-panels';
import { VIEW_FRAME } from './view-frame';

/** The owner's window (req-740): his usual size, not full screen. */
const WINDOW_WIDTH = 1360;

/** The width or height the rule `selector` of a stylesheet of the base sets, in px. */
function size(file: string, selector: string, property: 'width' | 'height' | 'border-left'): number {
  const css = readFileSync(join(__dirname, '..', file), 'utf8').replace(/\r\n/g, '\n');
  const start = css.indexOf(selector);
  const rule = css.slice(start, css.indexOf('}', start));
  return Number(new RegExp(`\\b${property}:\\s*(\\d+)px`).exec(rule)?.[1]);
}

describe('the frame of Notes and the views on it (req-740)', () => {
  it("leaves the document area 634 px at the owner's window of 1360 x 860: the rail, the two docks and the line at each dock's inner edge", () => {
    const rail = size('src/app/rail/rail.css', ':host', 'width');
    const line = size('src/app/dock/divider.css', '.divider-x', 'border-left');
    expect(WINDOW_WIDTH - rail - VIEW_FRAME.leftW - VIEW_FRAME.rightW - 2 * line).toBe(634);
  });

  it('is left 320 and right 360, with the two strips of Notes -- Source control third, where a reset of Notes put it before the frame (D-171)', () => {
    expect(VIEW_FRAME.leftW).toBe(320);
    expect(VIEW_FRAME.rightW).toBe(360);
    expect(VIEW_FRAME.left).toEqual(['calendar', 'files', 'git']);
    expect(VIEW_FRAME.right).toEqual(['find', 'tasks', 'outline', 'backlinks', 'assistant']);
  });

  it('names every panel of its strips in one strip only', () => {
    const strips = [...VIEW_FRAME.left, ...VIEW_FRAME.right];
    expect(new Set(strips).size).toBe(strips.length);
  });

  it('reads the plugins as it claims to: Source control, Find and the Assistant are among the panels it finds', () => {
    expect(dockPanels('git')).toEqual([['git', 'left', true]]);
    expect(dockPanels(BASE_SEARCH)).toEqual([['find', 'left', true]]);
    expect(dockPanels(BASE_HOST)).toEqual([['assistant', 'right', true]]);
    expect(dockPanels('assistant')).toEqual([]); // one host, one panel
    // A plugin that ships switched off is not the frame's to name; its panels follow the one rule for a panel not on the frame.
    expect(shippedSwitchedOn()).not.toContain('blender-bridge');
    expect(dockPanels('blender-bridge').map(([id]) => id).sort()).toEqual(['blender', 'blender-props']);
  }, 30_000);
});
