import type { MrsfComment } from '../../../shared/review';
import { unsentIds } from './unsent';

const message = (id: string, author: string, extra: Partial<MrsfComment> = {}): MrsfComment =>
  ({ id, author, text: id, timestamp: '2026-12-11T10:00:00Z', resolved: false, ...extra }) as MrsfComment;

/** req-849: which of his messages a send carries. */
describe('unsentIds (req-849)', () => {
  it('is the run of his messages at the thread end, after the last message of anyone else', () => {
    const thread = { root: message('a', 'Robert'), replies: [message('b', 'Pia'), message('c', 'Robert'), message('d', 'Robert')] };
    expect(unsentIds(thread, 'Robert')).toEqual(['c', 'd']);
  });

  it('a new comment of his is not sent; one she answered is, without a mark', () => {
    expect(unsentIds({ root: message('a', 'Robert'), replies: [] }, 'Robert')).toEqual(['a']);
    expect(unsentIds({ root: message('a', 'Robert'), replies: [message('b', 'Pia')] }, 'Robert')).toEqual([]);
  });

  it('leaves out what a send marked, a settled thread, and everything while the owner is unknown', () => {
    const thread = { root: message('a', 'Robert', { x_drey_handed: true }), replies: [message('b', 'Robert')] };
    expect(unsentIds(thread, 'Robert')).toEqual(['b']);
    expect(unsentIds({ root: message('a', 'Robert', { resolved: true }), replies: [] }, 'Robert')).toEqual([]);
    expect(unsentIds({ root: message('a', 'Robert'), replies: [] }, '')).toEqual([]);
  });

  it('a change of hers with no answer of his has nothing to send', () => {
    expect(unsentIds({ root: message('s', 'Pia'), replies: [] }, 'Robert')).toEqual([]);
  });
});
