import { describe, expect, it } from 'vitest';
import { LookRoom, PICTURES_PER_ANSWER } from './look-room';

describe('the pictures of one answer', () => {
  it('that no longer go to the model leave their places, and a round still takes four', () => {
    const room = new LookRoom();
    for (let shown = 0; shown < PICTURES_PER_ANSWER; shown += 4) {
      expect(room.take(4)).toBe(4);
      room.nextRound();
    }
    expect(room.take(1)).toBe('answer');
    room.cleared(4);
    expect(room.take(9)).toBe(4);
    room.cleared(4);
    expect(room.take(1)).toBe('round');
  });
});
