import { describe, expect, it, vi } from 'vitest';
import type { ServiceNotice, ServicePartView } from '../../shared/plugin-api/service-view';
import { PartNotices } from './part-notices';

const notice = (id: string, over: Partial<ServiceNotice> = {}): ServiceNotice => ({ id, tag: id, title: `About ${id}`, ...over });
const view = (...notices: readonly ServiceNotice[]): ServicePartView => ({ rows: {}, notices });

function board() {
  const shown: { title: string; body?: string; open: boolean; click: () => void }[] = [];
  const prepare = vi.fn();
  const drey = { open: vi.fn() };
  const notices = new PartNotices(
    {
      prepare,
      show: (what, clicked) => {
        const one = { ...what, open: true, click: clicked };
        shown.push(one);
        return { close: () => void (one.open = false) };
      },
    },
    drey,
  );
  return { notices, shown, prepare, drey, titles: () => shown.map(({ title }) => title) };
}

describe('PartNotices', () => {
  it('only remembers what a part lists at the first look at it, also when the part comes later', () => {
    const { notices, titles } = board();
    notices.look({ one: view(notice('a')) });
    notices.look({ one: view(notice('a')), two: view(notice('old')) });
    expect(titles()).toEqual([]);
    notices.look({ one: view(notice('a'), notice('b')), two: view(notice('old'), notice('new')) });
    expect(titles()).toEqual(['About b', 'About new']);
  });

  it('shows each id once: while it stands, when it was gone for a while, and after the part was', () => {
    const { notices, titles } = board();
    const looks: Readonly<Record<string, ServicePartView>>[] = [{ one: view() }, { one: view(notice('a')) }, { one: view(notice('a')) }, { one: view() }, { one: view(notice('a')) }, {}, { one: view(notice('a')) }];
    looks.forEach((views) => notices.look(views));
    expect(titles()).toEqual(['About a']);
  });

  it('keeps knowing what stands, however many came after it', () => {
    const { notices, titles } = board();
    notices.look({ one: view(notice('stays')) });
    for (let at = 0; at < 1_500; at++) {
      notices.look({ one: view(notice('stays'), notice(`n${at}`, { tag: 't' })) });
    }
    expect(titles()).toHaveLength(1_500);
    expect(titles()).not.toContain('About stays');
  });

  it('closes the one of the same tag first; the same tag of another part is another', () => {
    const { notices, shown } = board();
    notices.look({ one: view(), two: view() });
    notices.look({ one: view(notice('a', { tag: 't' })), two: view(notice('x', { tag: 't' })) });
    notices.look({ one: view(notice('a', { tag: 't' }), notice('b', { tag: 't' })) });
    expect(shown.map(({ title, open }) => [title, open])).toEqual([['About a', false], ['About x', true], ['About b', true]]);
  });

  it('a click opens what the notice names, of its own part; without a word it only opens Drey', () => {
    const { notices, shown, drey } = board();
    notices.look({ one: view(), two: view() });
    notices.look({ one: view(notice('a', { open: 'T-1' })), two: view(notice('b')) });
    shown.forEach(({ click }) => click());
    expect(drey.open.mock.calls).toEqual([[{ part: 'one', open: 'T-1' }], [undefined]]);
  });

  it('prepares nothing while no part has news to report', () => {
    const { notices, prepare } = board();
    notices.look({ one: { rows: {} } });
    expect(prepare).not.toHaveBeenCalled();
    notices.look({ one: view() });
    notices.look({ one: view(notice('a')) });
    expect(prepare).toHaveBeenCalledTimes(1);
  });
});
