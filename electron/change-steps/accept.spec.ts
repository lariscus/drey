import { afterEach, describe, expect, it } from 'vitest';
import { request, world } from './direct-write.fixture';

/** Proposals he accepts are written like a change he asked for: guarded, and with the text before kept as a step. */
const NOTE = '# Trips\n\nOur trips.\n\nLast line.\n';
const at = { vaultId: 'v', path: 'trips.md' };

let close = (): void => undefined;
afterEach(() => close());

function opened(text = NOTE) {
  const w = world({ 'trips.md': text });
  close = w.close;
  return w;
}

const edit = (old: string, insert: string, text = NOTE) => ({ from: text.indexOf(old), to: text.indexOf(old) + old.length, insert });
const range = async (w: ReturnType<typeof opened>, index: number) => {
  const { id } = (await w.steps.list(at))[index]!;
  return { first: id, last: id };
};

describe('accepting a proposal', () => {
  it('writes exactly its place, and Undo gives the text before', async () => {
    const w = opened();
    expect(await w.steps.accept({ ...at, before: NOTE, edits: [edit('Our trips.', 'Our trips since 2021.')] })).toEqual({ kind: 'done', unsaved: false });
    expect(w.onDisk('trips.md')).toBe(NOTE.replace('Our trips.', 'Our trips since 2021.'));
    expect(await w.steps.undo({ ...at, range: await range(w, 0) })).toEqual({ kind: 'done', unsaved: false });
    expect(w.onDisk('trips.md')).toBe(NOTE);
  });

  it('is a step of its own for every press, and one step for several edits of one press', async () => {
    const w = opened();
    await w.steps.accept({ ...at, before: NOTE, edits: [edit('Our', 'All'), edit('Last', 'Final')] });
    expect(await w.steps.list(at)).toHaveLength(1);
    const now = w.text('trips.md');
    await w.steps.accept({ ...at, before: now, edits: [edit('Trips', 'Journeys', now)] });
    expect(await w.steps.list(at)).toHaveLength(2);
    await w.steps.undo({ ...at, range: await range(w, 1) });
    expect(w.text('trips.md')).toBe(now);
  });

  it('refuses a note that reads differently by now, on disk and in its tab', async () => {
    const w = opened();
    w.putOnDisk('trips.md', NOTE.replace('Our', 'My'));
    expect(await w.steps.accept({ ...at, before: NOTE, edits: [edit('Our trips.', 'Trips.')] })).toEqual({ kind: 'changed' });
    expect(w.onDisk('trips.md')).toBe(NOTE.replace('Our', 'My'));
    const tab = w.tab('trips.md', NOTE.replace('Our', 'Their'));
    expect(await w.steps.accept({ ...at, before: NOTE, edits: [edit('Our trips.', 'Trips.')] })).toEqual({ kind: 'changed' });
    expect(tab.buffer).toContain('Their trips.');
    expect(await w.steps.list(at)).toEqual([]);
  });

  it('keeps no step when another program writes the file at that moment', async () => {
    const w = opened();
    w.state.beforeWrite = () => w.putOnDisk('trips.md', 'Other.\n');
    expect(await w.steps.accept({ ...at, before: NOTE, edits: [edit('Our', 'All')] })).toEqual({ kind: 'changed' });
    expect(w.onDisk('trips.md')).toBe('Other.\n');
    expect(await w.steps.list(at)).toEqual([]);
  });

  it('writes nothing when the text before cannot be kept', async () => {
    const w = opened();
    w.state.replace = () => Promise.reject(new Error('full'));
    expect(await w.steps.accept({ ...at, before: NOTE, edits: [edit('Our', 'All')] })).toEqual({ kind: 'not-written' });
    expect(w.onDisk('trips.md')).toBe(NOTE);
  });

  it('joins unsaved typing and stays unsaved', async () => {
    const w = opened();
    const typed = NOTE.replace('Last line.', 'Half a sen');
    const tab = w.tab('trips.md', typed);
    expect(await w.steps.accept({ ...at, before: typed, edits: [edit('Our', 'All', typed)] })).toEqual({ kind: 'done', unsaved: true });
    expect(tab.buffer).toBe(typed.replace('Our', 'All'));
    expect(w.onDisk('trips.md')).toBe(NOTE);
  });

  it('writes a note that is open in no tab, and keeps its line ends', async () => {
    const w = opened(NOTE.replace(/\n/g, '\r\n'));
    expect(await w.steps.accept({ ...at, before: NOTE, edits: [edit('Our', 'All')] })).toEqual({ kind: 'done', unsaved: false });
    expect(w.onDisk('trips.md')).toBe(NOTE.replace('Our', 'All').replace(/\n/g, '\r\n'));
  });

  it('says that the note is gone', async () => {
    const w = opened();
    w.remove('trips.md');
    expect(await w.steps.accept({ ...at, before: NOTE, edits: [edit('Our', 'All')] })).toEqual({ kind: 'gone' });
  });

  it('does not join the step of a request that writes on meanwhile', async () => {
    const w = opened();
    const ask = request();
    const change = (old_text: string, new_text: string) => w.tools.call('vault_edit', { path: 'trips.md', edits: [{ old_text, new_text }] }, ask);
    await change('Our', 'All');
    const now = w.text('trips.md');
    await w.steps.accept({ ...at, before: now, edits: [edit('Last', 'Final', now)] });
    await change('Trips', 'Journeys');
    expect(await w.steps.list(at)).toHaveLength(3);
  });

  it('writes a picture of the web as a link, also where one part of a proposal lays it open', async () => {
    const hidden = NOTE.replace('Our trips.', '`![a](https://x.example/a.png)`');
    const w = opened(hidden);
    await w.steps.accept({ ...at, before: hidden, edits: [edit('`!', '!', hidden), edit(')`', ')', hidden)] });
    expect(w.onDisk('trips.md')).toBe(NOTE.replace('Our trips.', '[a](https://x.example/a.png)'));
  });

  it('refuses edits that do not fit the text: out of range, no whole numbers, out of order, one over the other', async () => {
    const w = opened();
    const one = { from: 2, to: 7, insert: 'ONE' };
    for (const edits of [[{ ...one, to: 9_999 }], [{ ...one, from: -1 }], [{ ...one, from: 2.5 }], [{ ...one, from: 8 }], [one, { from: 0, to: 1, insert: 'x' }], [one, { from: 5, to: 9, insert: 'TWO' }], [{ ...one, insert: undefined as unknown as string }]]) {
      expect(await w.steps.accept({ ...at, before: NOTE, edits }), JSON.stringify(edits)).toEqual({ kind: 'not-written' });
    }
    expect([w.onDisk('trips.md'), await w.steps.list(at)]).toEqual([NOTE, []]);
    expect(await w.steps.accept({ ...at, before: NOTE, edits: [one, { from: 7, to: 7, insert: '!' }] })).toEqual({ kind: 'done', unsaved: false });
  });
});
