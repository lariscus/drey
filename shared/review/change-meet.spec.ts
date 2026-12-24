import { describe, expect, it } from 'vitest';
import { meetChanges, type Place, type Standing } from './change-meet';
import type { ChangePlace } from './mrsf-types';

/** An open change by `author` whose places stand at `spans` (`null`: it cannot be placed). */
function standing(id: string, author: string, spans: readonly (readonly [number, number])[] | null, count = spans?.length ?? 1): Standing {
  const places: ChangePlace[] = Array.from({ length: count }, () => ({ proposed: 'x', insertAfter: false }));
  return {
    comment: { id, author, timestamp: 't', text: 'Why.', resolved: false, type: 'suggestion', x_drey_proposed: 'x' },
    places,
    at: spans === null ? null : spans.map(([from, to]) => ({ from, to })),
  };
}

const place = (from: number, to: number): Place => ({ from, to, proposed: 'y', insertAfter: false });
const ids = (met: readonly { standing: Standing }[]): string[] => met.map((entry) => entry.standing.comment.id);

/** The assistant's changes of before are its own, whatever name they were signed with. */
it('meets an open change signed Pia as the own one of a call signed Assistant', () => {
  const meeting = meetChanges([standing('a', 'Pia', [[0, 5]]), standing('b', 'UX review', [[0, 5]])], [place(2, 4)], 'Assistant');
  expect([meeting.mine, meeting.others].map((met) => met.map((entry) => entry.standing.comment.id))).toEqual([['a'], ['b']]);
});

describe('meetChanges — a met change is never rewritten (D-286)', () => {
  it('her call over one place of her two-place change meets it, that one place touched', () => {
    const meeting = meetChanges([standing('a', 'Pia', [[0, 5], [20, 25]])], [place(2, 4)], 'Pia');
    expect(ids(meeting.mine)).toEqual(['a']);
    expect([...meeting.mine[0]!.touched]).toEqual([0]);
    expect(meeting.others).toEqual([]);
  });

  it('her call over two earlier changes of hers meets both, in file order', () => {
    const open = [standing('a', 'Pia', [[0, 5]]), standing('b', 'Pia', [[10, 15], [30, 35]])];
    const meeting = meetChanges(open, [place(3, 12)], 'Pia');
    expect(ids(meeting.mine)).toEqual(['a', 'b']);
    expect([...meeting.mine[1]!.touched]).toEqual([0]);
  });

  it('another author’s change met is among the others, whatever else the call meets', () => {
    const open = [standing('a', 'Pia', [[0, 5]]), standing('r', 'UX review', [[10, 15]])];
    const meeting = meetChanges(open, [place(1, 2), place(12, 13)], 'Pia');
    expect(ids(meeting.mine)).toEqual(['a']);
    expect(ids(meeting.others)).toEqual(['r']);
  });

  it('an end that touches counts; a change that cannot be placed and one apart are not met', () => {
    const open = [standing('t', 'UX review', [[5, 9]]), standing('dead', 'UX review', null), standing('apart', 'Pia', [[40, 45]])];
    const meeting = meetChanges(open, [place(0, 5)], 'Pia');
    expect(ids(meeting.others)).toEqual(['t']);
    expect(meeting.mine).toEqual([]);
  });
});
