import { FrameViews } from './frame-views';
import { FRAME_LAYOUT, presetDescription } from './preset-description';

/** A store in memory; `full` refuses every write. */
function storage(initial: Record<string, string> = {}, full = false): Pick<Storage, 'getItem' | 'setItem'> & { readonly files: Map<string, string> } {
  const files = new Map(Object.entries(initial));
  return {
    files,
    getItem: (key) => files.get(key) ?? null,
    setItem: (key, value) => {
      if (full) {
        throw new Error('full');
      }
      files.set(key, value);
    },
  };
}

describe('the views that stand on the frame', () => {
  it('Notes always does; a view of a plugin does once it says so, and the next start knows it before the plugin is there', () => {
    const store = storage({ 'drey.views.framed': '[]' });
    const views = new FrameViews(store);
    expect([views.has('notes'), views.has('acme.review')]).toEqual([true, false]);

    views.declare('acme.review', FRAME_LAYOUT);

    expect(views.has('acme.review')).toBe(true);
    expect(new FrameViews(store).has('acme.review')).toBe(true);
  });

  it('a view that is declared off the frame again leaves it, at the next start too', () => {
    const store = storage({ 'drey.views.framed': '["acme.review"]' });
    const views = new FrameViews(store);
    views.declare('acme.review', {});
    expect(views.has('acme.review')).toBe(false);
    expect(new FrameViews(store).has('acme.review')).toBe(false);
  });

  it('a layout stored before views declared themselves keeps the two that stood on the frame then', () => {
    const views = new FrameViews(storage());
    expect([views.has('tickets.work'), views.has('tickets.crew'), views.has('acme.review')]).toEqual([true, true, false]);
  });

  it('knows the panels each view names, in a strip or as open; a view that says nothing has those of Notes', () => {
    const views = new FrameViews(storage());
    views.declare('acme.review', presetDescription({ frame: true, left: ['review', 'files'], open: ['review', 'log'] }));
    expect([...views.own('acme.review')].sort()).toEqual(['assistant', 'backlinks', 'files', 'find', 'log', 'outline', 'review', 'tasks']);
    expect(views.lists('acme.review')?.left).toEqual(['review', 'files', 'calendar', 'git']);

    views.declare('acme.review', { left: { size: 300, panels: ['review'] } });
    expect([...views.own('acme.review')]).toEqual(['review']);
    expect(views.own('view-mine')).toEqual(views.own('notes'));
  });

  it('a damaged store and one that takes no write leave the views of this session as they are declared', () => {
    for (const store of [storage({ 'drey.views.framed': '{' }), storage({ 'drey.views.framed': '{"a":1}' }), storage({}, true)]) {
      const views = new FrameViews(store);
      views.declare('acme.review', FRAME_LAYOUT);
      expect([views.has('notes'), views.has('acme.review')]).toEqual([true, true]);
    }
  });
});
