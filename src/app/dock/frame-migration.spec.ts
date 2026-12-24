import type { DockState } from './dock.service';
import { FRAME_REVISION, dropRetired, putOnFrame, reframeSavedLayouts, reframeWorkingLayouts } from './frame-migration';

/** What req-425's Work view stored: its preset's lists as `DockService.merge` built them, with the plugins' panels. */
const OLD_WORK = {
  dock: {
    left: ['calendar', 'files', 'find', 'templates', 'git', 'tickets', 'crew', 'outline', 'backlinks'],
    right: ['assistant', 'comments'],
    bottom: [],
  },
  flexes: { calendar: 250, tickets: 340, assistant: 1 },
  open: { calendar: false, files: false, find: false, tickets: true, crew: false, assistant: true, comments: false },
  collapsed: {},
  leftW: 340,
  rightW: 400,
  bottomH: 280,
  foldedSides: [],
};

/** What req-425's Notes view stored. */
const OLD_NOTES = {
  dock: {
    left: ['calendar', 'files', 'templates', 'git', 'tickets', 'crew'],
    right: ['find', 'outline', 'comments', 'backlinks', 'assistant'],
    bottom: [],
  },
  flexes: { calendar: 250, files: 340 },
  open: { calendar: true, files: true, find: true, outline: true, comments: true },
  collapsed: { outline: true, comments: true },
  leftW: 300,
  rightW: 340,
  bottomH: 280,
  foldedSides: [],
};

/** The strips on the frame (D-171): the frame's panels in the frame's order, then every other panel in its stored order. */
const LEFT = ['calendar', 'files', 'git', 'tickets', 'crew', 'templates'];
const RIGHT = ['find', 'outline', 'backlinks', 'assistant'];

/** A layout as it reads once the Comments panel is retired (req-832): its id out of every dock list and record. */
function gone<T extends object>(layout: T): T {
  const out = { ...layout } as Record<string, unknown>;
  const dock = out['dock'] as Record<string, unknown> | undefined;
  if (dock !== undefined) {
    out['dock'] = Object.fromEntries(Object.entries(dock).map(([side, list]) => [side, Array.isArray(list) ? list.filter((id) => id !== 'comments') : list]));
  }
  for (const field of ['flexes', 'open', 'collapsed']) {
    const record = out[field] as Record<string, unknown> | undefined;
    if (record !== undefined) {
      out[field] = Object.fromEntries(Object.entries(record).filter(([id]) => id !== 'comments'));
    }
  }
  return out as T;
}

/** A store in memory. */
function storage(initial: Record<string, string> = {}): Storage {
  const files = new Map(Object.entries(initial));
  return {
    get length() {
      return files.size;
    },
    clear: () => files.clear(),
    getItem: (key) => files.get(key) ?? null,
    key: (index) => [...files.keys()][index] ?? null,
    removeItem: (key) => files.delete(key),
    setItem: (key, value) => {
      files.set(key, value);
    },
  };
}

/** A stored blob of working layouts as the specs read it. */
interface Blob {
  frame?: number;
  active?: string;
  views: Record<string, Record<string, unknown>>;
}

/** A stored blob of saved layouts as the specs read it. */
interface SavedBlob {
  frame?: number;
  views: Record<string, { dock: Record<string, unknown>; panes: unknown }>;
}

const read = <T>(store: Storage, key: string): T => JSON.parse(store.getItem(key) ?? 'null') as T;

describe('a dock layout put onto the frame (D-171)', () => {
  it('the old Work view, from before the frame: the two strips in the frame\'s order, every other panel after its frame\'s, and the frame\'s widths; open panels, weights, the bottom band and the folded sides stay', () => {
    expect(putOnFrame(OLD_WORK, 0)).toEqual({
      ...gone(OLD_WORK),
      dock: { left: LEFT, right: RIGHT, bottom: [] },
      leftW: 320,
      rightW: 360,
    });
  });

  it('the old Notes view, from before the frame: Templates stands after the frame\'s panels now; only the widths moved besides', () => {
    expect(putOnFrame(OLD_NOTES, 0)).toEqual({ ...gone(OLD_NOTES), dock: { left: LEFT, right: RIGHT, bottom: [] }, leftW: 320, rightW: 360 });
  });

  it('a panel the frame does not name stands after the frame\'s panels, in its stored order; a frame panel of the other strip comes to its own', () => {
    const stored = {
      dock: {
        left: ['calendar', 'acme', 'assistant', 'files', 'crew', 'tickets', 'review'],
        right: ['find'],
        bottom: [],
      },
      leftW: 300,
      rightW: 300,
    };
    expect(putOnFrame(stored, 0)).toEqual({
      ...stored,
      dock: { left: ['calendar', 'files', 'tickets', 'crew', 'acme', 'review'], right: ['find', 'assistant'], bottom: [] },
      leftW: 320,
      rightW: 360,
    });
  });

  it('from revision 1, Source control takes the frame\'s place wherever it stood, a panel of another plugin its place after the frame\'s -- and a width set since the first run is the owner\'s', () => {
    const stored: Partial<DockState> = {
      dock: {
        left: ['calendar', 'files', 'tickets', 'crew', 'git'],
        right: ['find', 'outline', 'comments', 'blender', 'backlinks', 'assistant'],
        bottom: [],
      },
      open: { calendar: true, files: true },
      collapsed: {},
      leftW: 400,
      rightW: 360,
      bottomH: 280,
      foldedSides: ['bottom'],
    };
    expect(putOnFrame(stored, 1)).toEqual({
      ...stored,
      dock: { left: ['calendar', 'files', 'git', 'tickets', 'crew'], right: [...RIGHT, 'blender'], bottom: [] },
    });
  });

  it('a frame panel in the bottom dock is no strip\'s: it stays there and is not doubled', () => {
    const stored = { dock: { left: ['calendar', 'files'], right: ['find'], bottom: ['assistant'] } };
    expect(putOnFrame(stored, 0)).toEqual({
      ...stored,
      dock: { left: ['calendar', 'files'], right: ['find'], bottom: ['assistant'] },
      leftW: 320,
      rightW: 360,
    });
  });

  it('is the same again, from either revision: the working layout and the saved one meet on the frame', () => {
    for (const from of [0, 1]) {
      const once = putOnFrame(OLD_WORK, from);
      expect(putOnFrame(once, FRAME_REVISION)).toEqual(once);
    }
  });

  it('a layout without dock lists takes the widths from before the frame, and nothing from revision 1', () => {
    expect(putOnFrame({ foldedSides: ['left'] }, 0)).toEqual({ foldedSides: ['left'], leftW: 320, rightW: 360 });
    expect(putOnFrame({ foldedSides: ['left'], leftW: 355 }, 1)).toEqual({ foldedSides: ['left'], leftW: 355 });
  });

  it('drops what is no panel id from the lists, as the dock\'s reader does', () => {
    const junk = { dock: { left: 'no', right: [7, 'assistant'], bottom: [] } } as unknown as Partial<DockState>;
    expect(putOnFrame(junk, 0)).toEqual({
      dock: { left: [], right: ['assistant'], bottom: [] },
      leftW: 320,
      rightW: 360,
    });
  });
});

describe('the working layouts, localStorage drey.dock (req-740, D-171)', () => {
  const KEY = 'drey.dock';

  it('the frame\'s views go onto the frame once, the parked ones and the active one alike; a user view and another plugin\'s view stay', () => {
    const store = storage({
      [KEY]: JSON.stringify({
        active: 'tickets.crew',
        views: { notes: OLD_NOTES, 'tickets.work': OLD_WORK, 'tickets.crew': OLD_WORK, 'view-abc-1': OLD_WORK, 'acme.review': OLD_WORK },
      }),
    });

    reframeWorkingLayouts(store, KEY);

    const stored = read<Blob>(store, KEY);
    expect(stored.frame).toBe(FRAME_REVISION);
    expect(stored.active).toBe('tickets.crew');
    for (const id of ['tickets.work', 'tickets.crew']) {
      expect(stored.views[id]).toEqual({ ...gone(OLD_WORK), dock: { left: LEFT, right: RIGHT, bottom: [] }, leftW: 320, rightW: 360 });
    }
    expect(stored.views['notes']).toEqual({ ...gone(OLD_NOTES), dock: { left: LEFT, right: RIGHT, bottom: [] }, leftW: 320, rightW: 360 });
    expect(stored.views['view-abc-1']).toEqual(gone(OLD_WORK));
    expect(stored.views['acme.review']).toEqual(gone(OLD_WORK));
  });

  it('a layout stored before views is the Notes view: it goes onto the frame in one go', () => {
    const store = storage({ [KEY]: JSON.stringify({ dock: { left: ['calendar', 'files', 'git'] }, leftW: 333, foldedSides: ['left'] }) });

    reframeWorkingLayouts(store, KEY);

    expect(read(store, KEY)).toEqual({
      dock: { left: ['calendar', 'files', 'git'], right: [] },
      leftW: 320,
      rightW: 360,
      foldedSides: ['left'],
      frame: FRAME_REVISION,
    });
  });

  it("a profile put onto the frame under revision 1 is aligned once more: the strips of the three views come out equal, a width set since stays, and a user view stays", () => {
    // What revision 1 left: Source control behind the Work list in Notes and before it in Work, and a panel of
    // another plugin in two places -- the strips reordered at every switch, although no panel came or went.
    const notes = {
      dock: { left: ['calendar', 'files', 'tickets', 'crew', 'git'], right: ['find', 'outline', 'comments', 'blender', 'backlinks', 'assistant'], bottom: [] },
      open: { calendar: true, files: true },
      collapsed: {},
      leftW: 400,
      rightW: 360,
      bottomH: 280,
      foldedSides: [],
    };
    const work = {
      dock: { left: ['calendar', 'files', 'git', 'tickets', 'crew'], right: ['find', 'outline', 'comments', 'backlinks', 'blender', 'assistant'], bottom: [] },
      open: { tickets: true, assistant: true },
      collapsed: {},
      leftW: 320,
      rightW: 360,
      bottomH: 280,
      foldedSides: [],
    };
    const crew = { ...work, open: { crew: true, assistant: true }, foldedSides: ['bottom'] };
    const mine = { dock: { left: ['files', 'git', 'calendar'], right: ['assistant'] }, open: { files: true }, leftW: 280, rightW: 410 };
    const store = storage({
      [KEY]: JSON.stringify({ frame: 1, active: 'notes', views: { notes, 'tickets.work': work, 'tickets.crew': crew, 'view-abc-1': mine } }),
    });

    reframeWorkingLayouts(store, KEY);

    const stored = read<Blob>(store, KEY);
    const aligned = { left: ['calendar', 'files', 'git', 'tickets', 'crew'], right: [...RIGHT, 'blender'], bottom: [] };
    expect(stored.frame).toBe(FRAME_REVISION);
    for (const id of ['notes', 'tickets.work', 'tickets.crew']) {
      expect(stored.views[id]?.['dock']).toEqual(aligned);
    }
    expect(stored.views['notes']).toEqual({ ...notes, dock: aligned });
    expect(stored.views['tickets.work']).toEqual({ ...work, dock: aligned });
    expect(stored.views['tickets.crew']).toEqual({ ...crew, dock: aligned });
    expect(stored.views['view-abc-1']).toEqual(mine);
  });

  it('a layout that never saw the frame is put onto it in one go: the same end state as over revision 1', () => {
    // What revision 1's migration made of the old Work view: Source control and Templates kept their places in
    // front of the Work list.
    const overRevisionOne = {
      ...OLD_WORK,
      dock: { left: ['calendar', 'files', 'templates', 'git', 'tickets', 'crew'], right: RIGHT, bottom: [] },
      leftW: 320,
      rightW: 360,
    };
    const direct = storage({ [KEY]: JSON.stringify({ active: 'tickets.work', views: { 'tickets.work': OLD_WORK } }) });
    const stepwise = storage({
      [KEY]: JSON.stringify({ frame: 1, active: 'tickets.work', views: { 'tickets.work': overRevisionOne } }),
    });

    reframeWorkingLayouts(direct, KEY);
    reframeWorkingLayouts(stepwise, KEY);

    expect(read<Blob>(direct, KEY)).toEqual(read<Blob>(stepwise, KEY));
    expect(read<Blob>(direct, KEY).views['tickets.work']).toEqual({
      ...gone(OLD_WORK),
      dock: { left: LEFT, right: RIGHT, bottom: [] },
      leftW: 320,
      rightW: 360,
    });
  });

  it('once: a width the owner sets afterwards is his at the next start', () => {
    const store = storage({ [KEY]: JSON.stringify({ active: 'notes', views: { notes: OLD_NOTES } }) });
    reframeWorkingLayouts(store, KEY);
    const resized = read<Blob>(store, KEY);
    resized.views['notes']!['leftW'] = 480;
    store.setItem(KEY, JSON.stringify(resized));

    reframeWorkingLayouts(store, KEY);

    expect(read<Blob>(store, KEY).views['notes']!['leftW']).toBe(480);
    expect(read<Blob>(store, KEY).views['notes']!['rightW']).toBe(360);
  });

  it('a blob of a later revision, a damaged store and a missing one are left alone', () => {
    const newer = JSON.stringify({ frame: FRAME_REVISION + 1, active: 'notes', views: { notes: { leftW: 999 } } });
    const store = storage({ [KEY]: newer, damaged: '{ not json', hollow: 'null' });

    reframeWorkingLayouts(store, KEY);
    reframeWorkingLayouts(store, 'damaged');
    reframeWorkingLayouts(store, 'hollow');
    reframeWorkingLayouts(store, 'missing');

    expect(store.getItem(KEY)).toBe(newer);
    expect(store.getItem('damaged')).toBe('{ not json');
    expect(store.getItem('hollow')).toBe('null');
    expect(store.getItem('missing')).toBeNull();
  });

  it('a store that cannot be written does not fail the start', () => {
    const readOnly = {
      getItem: (): string => JSON.stringify(OLD_NOTES),
      setItem: (): void => {
        throw new Error('QuotaExceededError');
      },
    } as unknown as Storage;

    let failed = false;
    try {
      reframeWorkingLayouts(readOnly, KEY);
    } catch {
      failed = true;
    }
    expect(failed).toBe(false);
  });
});

describe('the saved layouts, localStorage drey.views.saved (req-740, D-171)', () => {
  const KEY = 'drey.views.saved';

  it('the dock of the frame\'s views goes onto the frame; their panes and every other view stay', () => {
    const panes = { root: 'p1', panes: { p1: { tabs: ['a.md'] } } };
    const mine = { dock: OLD_WORK, panes };
    const store = storage({
      [KEY]: JSON.stringify({
        views: { notes: { dock: OLD_NOTES, panes }, 'tickets.work': { dock: OLD_WORK, panes }, 'view-abc-1': mine, 'acme.review': mine },
      }),
    });

    reframeSavedLayouts(store, KEY);

    const stored = read<SavedBlob>(store, KEY);
    expect(stored.frame).toBe(FRAME_REVISION);
    expect(stored.views['notes']).toEqual({ dock: { ...gone(OLD_NOTES), dock: { left: LEFT, right: RIGHT, bottom: [] }, leftW: 320, rightW: 360 }, panes });
    expect(stored.views['tickets.work']).toEqual({ dock: { ...gone(OLD_WORK), dock: { left: LEFT, right: RIGHT, bottom: [] }, leftW: 320, rightW: 360 }, panes });
    expect(stored.views['view-abc-1']).toEqual({ dock: gone(OLD_WORK), panes });
    expect(stored.views['acme.review']).toEqual({ dock: gone(OLD_WORK), panes });
  });

  it('from revision 1 the strips are aligned once more, a width set since stays, and the panes stay', () => {
    const panes = { root: 'p1', panes: { p1: { tabs: ['a.md'] } } };
    const mine = { dock: OLD_WORK, panes };
    const store = storage({
      [KEY]: JSON.stringify({
        frame: 1,
        views: {
          notes: { dock: { dock: { left: ['calendar', 'files', 'tickets', 'crew', 'git'], right: RIGHT, bottom: [] }, leftW: 400, rightW: 360 }, panes },
          'view-abc-1': mine,
        },
      }),
    });

    reframeSavedLayouts(store, KEY);

    const stored = read<SavedBlob>(store, KEY);
    expect(stored.frame).toBe(FRAME_REVISION);
    expect(stored.views['notes']).toEqual({
      dock: { dock: { left: ['calendar', 'files', 'git', 'tickets', 'crew'], right: RIGHT, bottom: [] }, leftW: 400, rightW: 360 },
      panes,
    });
    expect(stored.views['view-abc-1']).toEqual({ dock: gone(OLD_WORK), panes });
  });

  it('once: what *Save view* keeps after the frame is not touched again', () => {
    const store = storage({ [KEY]: JSON.stringify({ views: { notes: { dock: OLD_NOTES, panes: {} } } }) });
    reframeSavedLayouts(store, KEY);
    const saved = read<SavedBlob>(store, KEY);
    saved.views['notes']!.dock['leftW'] = 480;
    store.setItem(KEY, JSON.stringify(saved));

    reframeSavedLayouts(store, KEY);

    expect(read<SavedBlob>(store, KEY).views['notes']!.dock['leftW']).toBe(480);
  });
});

/** What D-185 found in each of the owner's three views: the Terminal, by its plugin's default, in a bottom dock nothing folded. */
const WITH_TERMINAL = { ...OLD_NOTES, dock: { ...OLD_NOTES.dock, bottom: ['terminal'] }, open: { ...OLD_NOTES.open, terminal: true } };

/** A band the owner made himself: the Calendar, a panel of the frame, moved down by hand -- beside the Terminal. */
const HIS_BAND = { ...WITH_TERMINAL, dock: { ...WITH_TERMINAL.dock, bottom: ['calendar', 'terminal'] } };

describe("the bottom band of the frame's views, folded once (D-185)", () => {
  const WORKING = 'drey.dock';
  const SAVED = 'drey.views.saved';
  /** `layout` with its two strips in the frame's order and `bottom` as its bottom dock. */
  const aligned = <L extends object>(layout: L, bottom: string[]): L =>
    gone({ ...layout, dock: { left: LEFT, right: RIGHT, bottom } }) as L;

  it("a band no hand arranged -- the Terminal's -- is folded; an empty bottom dock, one folded already and a band of his own stay", () => {
    const folded = { ...aligned(WITH_TERMINAL, ['terminal']), foldedSides: ['bottom'] };
    expect(putOnFrame(WITH_TERMINAL, 2)).toEqual(folded);
    expect(putOnFrame({ ...WITH_TERMINAL, foldedSides: ['left'] }, 1)).toEqual({ ...folded, foldedSides: ['left', 'bottom'] });
    expect(putOnFrame({ ...WITH_TERMINAL, foldedSides: ['bottom'] }, 0)).toEqual({ ...folded, leftW: 320, rightW: 360 });
    // His own band, a panel of the frame in it: his widths and his dock, as they are.
    expect(putOnFrame(HIS_BAND, 2)).toEqual(aligned(HIS_BAND, ['calendar', 'terminal']));
    expect(putOnFrame(OLD_NOTES, 2)).toEqual(aligned(OLD_NOTES, []));
  });

  it('nothing moves at the current revision, whatever the bottom dock holds', () => {
    const folded = putOnFrame(WITH_TERMINAL, 2);
    expect(putOnFrame(folded, FRAME_REVISION)).toEqual(folded);
    // A dock he opened since is not folded again.
    expect(putOnFrame({ ...folded, foldedSides: [] }, FRAME_REVISION)).toEqual({ ...folded, foldedSides: [] });
  });

  it("the working layouts: Notes, Work and Agents are folded once where the Terminal fills the bottom dock, a band of his own and a view of his own stay", () => {
    const mine = { ...WITH_TERMINAL, dock: { left: ['files'], right: ['assistant'], bottom: ['terminal'] } };
    const store = storage({
      [WORKING]: JSON.stringify({
        frame: 2,
        active: 'notes',
        views: { notes: WITH_TERMINAL, 'tickets.work': WITH_TERMINAL, 'tickets.crew': HIS_BAND, 'view-abc-1': mine },
      }),
    });

    reframeWorkingLayouts(store, WORKING);

    const stored = read<Blob>(store, WORKING);
    expect(stored.frame).toBe(FRAME_REVISION);
    expect(stored.views['notes']).toEqual({ ...aligned(WITH_TERMINAL, ['terminal']), foldedSides: ['bottom'] });
    expect(stored.views['tickets.work']).toEqual({ ...aligned(WITH_TERMINAL, ['terminal']), foldedSides: ['bottom'] });
    expect(stored.views['tickets.crew']).toEqual(aligned(HIS_BAND, ['calendar', 'terminal']));
    expect(stored.views['view-abc-1']).toEqual(gone(mine));
  });

  it("the saved layouts: the same of what *Save view* kept, so *Revert view* meets the working layout; the panes and a view of his own stay", () => {
    const panes = { root: 'p1', panes: { p1: { tabs: ['a.md'] } } };
    const mine = { dock: WITH_TERMINAL, panes };
    const store = storage({
      [SAVED]: JSON.stringify({
        frame: 2,
        views: { notes: { dock: WITH_TERMINAL, panes }, 'tickets.work': { dock: WITH_TERMINAL, panes }, 'view-abc-1': mine },
      }),
    });

    reframeSavedLayouts(store, SAVED);

    const stored = read<SavedBlob>(store, SAVED);
    expect(stored.frame).toBe(FRAME_REVISION);
    const dock = { ...aligned(WITH_TERMINAL, ['terminal']), foldedSides: ['bottom'] };
    expect(stored.views['notes']).toEqual({ dock, panes });
    expect(stored.views['tickets.work']).toEqual({ dock, panes });
    expect(stored.views['view-abc-1']).toEqual({ dock: gone(WITH_TERMINAL), panes });
  });

  it('once: a dock he opens afterwards is his at the next start', () => {
    const store = storage({ [WORKING]: JSON.stringify({ frame: 2, active: 'notes', views: { notes: WITH_TERMINAL } }) });
    reframeWorkingLayouts(store, WORKING);
    const opened = read<Blob>(store, WORKING);
    opened.views['notes']!['foldedSides'] = [];
    store.setItem(WORKING, JSON.stringify(opened));

    reframeWorkingLayouts(store, WORKING);

    expect(read<Blob>(store, WORKING).views['notes']!['foldedSides']).toEqual([]);
  });
});

describe('the retired Comments panel is dropped from a layout stored before revision 4 (req-832)', () => {
  const stored = {
    dock: { left: ['calendar', 'files'], right: ['find', 'comments', 'assistant'], bottom: [] as string[] },
    flexes: { comments: 300, assistant: 1 },
    open: { find: true, comments: true, assistant: false },
    collapsed: { comments: true },
    leftW: 300,
    rightW: 340,
  };
  const without = {
    dock: { left: ['calendar', 'files'], right: ['find', 'assistant'], bottom: [] as string[] },
    flexes: { assistant: 1 },
    open: { find: true, assistant: false },
    collapsed: {},
    leftW: 300,
    rightW: 340,
  };

  it('a layout stored at revision 3 loses it from the docks, the open and folded records and the weights', () => {
    expect(dropRetired(stored, 3)).toEqual(without);
    expect(dropRetired(stored, 0)).toEqual(without);
  });

  it('a layout stored at revision 4 is left as it is', () => {
    expect(dropRetired(stored, 4)).toBe(stored);
    expect(dropRetired(stored, FRAME_REVISION)).toEqual(stored);
  });

  it('a user view of the working layouts loses it and is otherwise unchanged', () => {
    const store = storage({ 'drey.dock': JSON.stringify({ frame: 3, active: 'notes', views: { 'view-abc-1': stored } }) });

    reframeWorkingLayouts(store, 'drey.dock');

    expect(read<Blob>(store, 'drey.dock').views['view-abc-1']).toEqual(without);
  });

  it('a user view of the saved layouts loses it, its panes stay', () => {
    const panes = { root: 'p1', panes: { p1: { tabs: ['a.md'] } } };
    const store = storage({ 'drey.views.saved': JSON.stringify({ frame: 3, views: { 'view-abc-1': { dock: stored, panes } } }) });

    reframeSavedLayouts(store, 'drey.views.saved');

    expect(read<SavedBlob>(store, 'drey.views.saved').views['view-abc-1']).toEqual({ dock: without, panes });
  });

  it('a user view stored at revision 4 keeps whatever it holds', () => {
    const store = storage({ 'drey.dock': JSON.stringify({ frame: 4, active: 'notes', views: { 'view-abc-1': stored } }) });

    reframeWorkingLayouts(store, 'drey.dock');

    expect(read<Blob>(store, 'drey.dock').views['view-abc-1']).toEqual(stored);
  });
});
