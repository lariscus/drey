/**
 * Tells the main side that an answer will be read, so that the model of the voice for both languages is loaded before
 * its first sentence. The message that goes out is the first sign of an answer, its first words are the last one.
 */
import type { ConversationScreen, ScreenAnswer } from '../../../shared/plugin-api/renderer';
import type { Voice } from './voice.js';

/** With SDK 1.254 the chat says that it works; before it, only that the answer on screen is left behind. */
type Screen = Pick<ConversationScreen, 'answer'> & { readonly talk?: { state(): string } };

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
  hear(screen: Screen): void {
    const answer = screen.answer();
    const before = this.seen.get(screen) ?? { no: null, works: false };
    const now: Seen = { no: answer?.no ?? null, works: works(screen, answer) };
    this.seen.set(screen, now);
    const begins = now.no !== null && now.no !== before.no;
    if (this.voice.on && (begins || (now.works && !before.works))) {
      this.prepare(begins);
    }
  }
}

const works = ({ talk }: Screen, answer: ScreenAnswer | null): boolean => (talk === undefined ? answer?.state === 'left' : talk.state() === 'working');
