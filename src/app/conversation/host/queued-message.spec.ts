import { describe, expect, it } from 'vitest';
import { afterTurn, QueuedMessage } from './queued-message';

describe('QueuedMessage (req-464)', () => {
  it('holds one message, gathering further sends a blank line apart', () => {
    const queue = new QueuedMessage();
    expect(queue.peek()).toBeNull();
    queue.add('  first  ');
    queue.add('   ');
    queue.add('second');
    expect(queue.peek()).toBe('first\n\nsecond');
    expect(queue.take()).toBe('first\n\nsecond');
    expect(queue.take()).toBeNull();
  });

  it('drops what waits on clear', () => {
    const queue = new QueuedMessage();
    queue.add('later');
    queue.clear();
    expect(queue.peek()).toBeNull();
  });
});

describe('afterTurn', () => {
  it('sends the queued message once the turn is answered', () => {
    expect(afterTurn(true, 'question', 'next one', '')).toEqual({ send: 'next one', restore: null });
    expect(afterTurn(true, 'question', null, 'typing')).toEqual({ send: null, restore: null });
  });

  it('sends nothing after a failed or cancelled turn and gives every word back to the composer', () => {
    expect(afterTurn(false, 'question', 'next one', 'still typing')).toEqual({
      send: null,
      restore: 'question\n\nnext one\n\nstill typing',
    });
    expect(afterTurn(false, 'question', null, '')).toEqual({ send: null, restore: 'question' });
  });
});
