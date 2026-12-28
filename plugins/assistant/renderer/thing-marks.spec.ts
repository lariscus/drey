import { describe, expect, it, vi } from 'vitest';
import { ThingMarks } from './thing-marks';

const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

function setUp(own: string | null = null) {
  const reads: string[] = [];
  const hangs = new Set<string>();
  const marks = new ThingMarks(
    {
      ofTab: async (tab) => ({ ability: 'demo', id: tab }),
      titleOf: ({ id }) => (reads.push(id), hangs.has(id) ? new Promise(() => undefined) : Promise.resolve(`T${id}`)),
    },
    () => own,
    () => undefined,
  );
  return { marks, reads, hangs, keys: () => marks.all().map(({ key }) => key) };
}

describe('the marks of the things', () => {
  it('keep the list waiting for a title only a moment', async () => {
    const { marks, hangs } = setUp('demo::own');
    hangs.add('bad').add('own');
    vi.useFakeTimers();
    let ready = false;
    void marks.named(['demo::a', 'demo::bad', 'demo::c']).then(() => (ready = true));
    await vi.advanceTimersByTimeAsync(1_000);
    vi.useRealTimers();
    expect([ready, marks.titleOf('demo::a'), marks.titleOf('demo::bad'), marks.titleOf('demo::c')]).toEqual([true, 'Ta', null, 'Tc']);
  });

  it('read again after a change only what is marked, and the rest when the list asks', async () => {
    const { marks, reads } = setUp('demo::own');
    const all = Array.from({ length: 50 }, (_, i) => `demo::${i}`);
    marks.follow('front');
    await marks.named([...all, 'demo::own']);
    reads.length = 0;
    marks.refresh();
    await tick();
    expect([...reads].sort()).toEqual(['front', 'own']);
    marks.refresh();
    marks.refresh();
    marks.refresh();
    await tick();
    expect(reads.length).toBeLessThanOrEqual(6);
    reads.length = 0;
    await marks.named(all);
    expect(reads).toHaveLength(50);
    await marks.named(all);
    expect(reads).toHaveLength(50);
  });

  it('keep off the thing of the chat while he looks at other tabs, and bring back that of a tab he returns to', async () => {
    const { marks, keys } = setUp('demo::own');
    marks.follow('a');
    await marks.named(['demo::own', 'demo::a']);
    expect(keys()).toEqual(['demo::own', 'demo::a']);
    marks.drop('demo::own');
    marks.drop('demo::a');
    marks.follow('b');
    await tick();
    expect(keys()).toEqual(['demo::b']);
    marks.follow('a');
    await tick();
    expect(keys()).toEqual(['demo::a']);
    marks.follow('own');
    await tick();
    marks.follow('a');
    await tick();
    expect(keys()).toEqual(['demo::a']);
    marks.anew();
    expect(keys()).toEqual(['demo::own', 'demo::a']);
  });
});
