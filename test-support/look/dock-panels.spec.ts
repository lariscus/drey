import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BASE_HOST, BASE_SEARCH, dockPanels, shippedSwitchedOn } from './dock-panels';
import { rows } from './lists';

describe('the side docks of the views on the frame of Notes (req-740)', () => {
  it('every panel that a plugin shipping switched on registers in a side dock is named by the frame or brings its order, so it has one place in every view (D-171)', () => {
    const plugins = [...shippedSwitchedOn(), ...(existsSync('src/app') ? [BASE_HOST, BASE_SEARCH] : [])];
    expect(plugins.length).toBeGreaterThan(0);
    const off = plugins.flatMap((plugin) =>
      dockPanels(plugin)
        .filter(([id, dock, ordered]) => dock !== 'bottom' && !rows('framePanels').includes(id) && !ordered)
        .map(([id, dock]) => `${plugin}'s "${id}" (${dock})`),
    );
    expect(off).toEqual([]);
  }, 30_000); // it reads every renderer source of the plugins; cold, that outlasts 5 s
});
