/**
 * Tells the main side that an answer will be read, so that the model of the voice for both languages is loaded before
 * its first sentence. The message that goes out is the first sign of an answer, its first words are the last one.
 */
import type { ConversationScreen } from '../../../shared/plugin-api/renderer';
import type { Voice } from './voice.js';

interface Seen {
  readonly no: number | null;
  readonly works: boolean;
}

export class Awaited {
  private readonly seen = new WeakMap<object, Seen>();
  private on = false;

  constructor(
    private readonly voice: Pick<Voice, 'on' | 'subscribe'>,
    /** `begins`: the first words of a new answer are there. */
    private readonly prepare: (begins: boolean) => void,
  ) {
    // Reading was switched on, or a conversation by voice begins.
    voice.subscribe(() => {
      const before = this.on;
      this.on = voice.on;
      if (this.on && !before) {
        prepare(false);
      }
    });
  }

  /** The chat changed. Asked before the voice hears of it, so that the new answer is known before its first sentence. */
  hear(screen: Pick<ConversationScreen, 'answer' | 'talk'>): void {
    const before = this.seen.get(screen) ?? { no: null, works: false };
    const now: Seen = { no: screen.answer()?.no ?? null, works: screen.talk?.state() === 'working' };
    this.seen.set(screen, now);
    const begins = now.no !== null && now.no !== before.no;
    if (this.voice.on && (begins || (now.works && !before.works))) {
      this.prepare(begins);
    }
  }
}
