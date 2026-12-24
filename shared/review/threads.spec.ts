import { describe, expect, it } from 'vitest';
import { companionSignature } from './companion-author';
import { countThreadsAwaiting } from './threads';
import type { MrsfComment } from './mrsf-types';

function comment(id: string, author: string, extra: Partial<MrsfComment> = {}): MrsfComment {
  return { id, author, timestamp: '2026-12-01T10:00:00+01:00', text: id, resolved: false, ...extra };
}

describe('countThreadsAwaiting (req-663)', () => {
  it('leaves out the threads Pia wrote last, resolved ones and counts the rest', () => {
    const comments = [
      comment('a', 'Pia'),
      comment('b', 'Pia'),
      comment('b1', 'Owner', { reply_to: 'b' }),
      comment('c', 'Owner'),
      comment('c1', 'Pia', { reply_to: 'c' }),
      comment('d', 'Owner', { resolved: true }),
      comment('e', 'Owner'),
    ];
    // a and c wait on the owner; d is resolved; b (owner replied) and e (owner's own) wait on Pia.
    expect(countThreadsAwaiting(comments, 'Pia')).toBe(2);
  });

  it('is 0 when every open thread ends with Pia', () => {
    expect(countThreadsAwaiting([comment('a', 'Pia'), comment('b', 'pia')], 'Pia')).toBe(0);
  });

  it('counts no thread the assistant ended under another of its names, in one file', () => {
    const mixed = [comment('a', 'Pia'), comment('b', 'Assistant'), comment('c', 'Juno'), comment('d', 'Owner'), comment('e', 'UX review')];
    expect(countThreadsAwaiting(mixed, 'Assistant')).toBe(3);
    expect(countThreadsAwaiting(mixed, companionSignature('Juno'))).toBe(2);
  });
});
