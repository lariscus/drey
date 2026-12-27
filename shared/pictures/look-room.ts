import { PICTURES_AT_ONCE } from './types';

/** So many pictures one answer shows its model: each goes out again in every later round. */
export const PICTURES_PER_ANSWER = 16;

/** Why a look gets no picture any more. */
export type NoRoom = 'round' | 'answer';

/** Counts the pictures of one answer: four in a round, and an end for the whole. */
export class LookRoom {
  private round = 0;
  private answer = 0;

  /** Another request goes to the model: what was shown up to now is with it. */
  nextRound(): void {
    this.round = 0;
  }

  /** As many of the wanted pictures as still go, taken at once; {@link giveBack} what was not shown. */
  take(wanted: number): number | NoRoom {
    const left = PICTURES_PER_ANSWER - this.answer;
    const taken = Math.min(wanted, left, PICTURES_AT_ONCE - this.round);
    if (taken <= 0) {
      return left <= 0 ? 'answer' : 'round';
    }
    this.round += taken;
    this.answer += taken;
    return taken;
  }

  /** So many pictures of earlier rounds no longer go to the model: others may be shown in their place. */
  cleared(count: number): void {
    this.answer -= count;
  }

  giveBack(count: number): void {
    this.round = Math.max(0, this.round - count);
    this.answer -= count;
  }
}
