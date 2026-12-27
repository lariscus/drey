/**
 * A conversation by voice: the user speaks, a pause sends, the answer is read, the microphone goes on again. It decides
 * when; the field is the host's (`ScreenTalk`), the sound the recognition's, the voice whatever `Voice` speaks with. A
 * card or a dialog is never answered here: while one waits, the microphone is off.
 */
import type { DictationEnd, ScreenState, ScreenTalk, Talk } from '../../../shared/plugin-api/renderer';
import type { Voice } from './voice.js';

export interface ConversationWords {
  readonly works: string;
  readonly speaks: string;
  readonly decide: string;
  readonly answer: string;
  readonly goOn: string;
}

export interface ConversationDeps {
  readonly voice: Pick<Voice, 'converse' | 'announce' | 'reading' | 'setup' | 'subscribe'>;
  readonly words: ConversationWords;
  /** When he last pressed a key or a button in this window. */
  hand(): number;
  /** A conversation begins: one in another window is over. */
  begins?(): void;
}

/** What one run of the recognition tells the conversation. */
export interface ConversationRun {
  words(text: string): void;
  /** Nobody has spoken for so many seconds; told only once there are words. */
  pause(seconds: number): void;
  ended(end: DictationEnd): void;
}

/** So long after the last word the ring begins to close. */
const RING_S = 1;
/** Work that took longer may have sent the user out of the room. */
const LONG_MS = 2 * 60_000;
/** Between an answer and what comes with it, a message that waited or a card, the chat rests for a moment. */
const SETTLE_MS = 300;
/** Of several dialogs in a row only the first is announced. */
const AGAIN_MS = 10_000;

/**
 * `sending`: the last words are still to come. `working`: also while the answer is read. `waiting`: for his hand.
 * `correcting`: he changes the text. `resting`: after long work.
 */
type Phase = 'listening' | 'sending' | 'working' | 'waiting' | 'correcting' | 'resting';

export class Conversation {
  private screen: ScreenTalk | null = null;
  private talk: Talk | null = null;
  private phase: Phase = 'working';
  /** The microphone was asked for and the run has not begun. */
  private asked = false;
  private run = 0;
  /** What he said last, for the language. */
  private said = '';
  private busy = false;
  /** Since when something waits for his hand, and whether it is a menu he opened. */
  private waits = 0;
  private choosing = false;
  /** When the work began, and when it was done. */
  private since = 0;
  private done: number | null = null;
  private announced = -AGAIN_MS;
  private settling: ReturnType<typeof setTimeout> | null = null;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly deps: ConversationDeps) {
    deps.voice.subscribe(() => this.follow());
  }

  on(screen: ScreenTalk): boolean {
    return this.screen === screen;
  }

  press(screen: ScreenTalk): void {
    const mine = this.on(screen);
    this.end();
    if (!mine) {
      this.begin(screen);
    }
  }

  /** Over, wherever it stands. */
  end(): void {
    const { talk } = this;
    if (talk !== null) {
      this.over();
      talk.end();
    }
  }

  /** The chat, the voice or what is installed is another than before. */
  follow(): void {
    const { screen } = this;
    const setup = this.deps.voice.setup;
    if (screen === null) {
      return;
    }
    if (setup === null || setup.fault !== null || setup.listening.state !== 'installed') {
      this.end();
      return;
    }
    const state = screen.state();
    if (state !== 'idle' && state !== 'working') {
      this.wait(state);
      return;
    }
    this.busy = state === 'working';
    this.done = this.busy ? null : (this.done ?? Date.now());
    if (this.phase === 'waiting' || (this.phase === 'resting' && this.busy)) {
      this.goOnFrom(this.phase === 'waiting' ? this.seen() : Date.now());
    } else if (this.phase === 'working') {
      this.goOn();
    }
  }

  /** The recognition begins to listen; null: not for this conversation, which is over then. */
  heard(): ConversationRun | null {
    if (!this.asked) {
      this.end();
      return null;
    }
    this.become('listening');
    const no = ++this.run;
    const mine = (act: () => void): void => {
      if (this.talk !== null && no === this.run) {
        act();
      }
    };
    return {
      words: (text) => mine(() => void (this.said = text)),
      pause: (seconds) => mine(() => this.pause(seconds)),
      ended: (end) => mine(() => this.ended(end)),
    };
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private begin(screen: ScreenTalk): void {
    this.screen = screen;
    this.busy = false;
    this.since = Date.now();
    this.said = '';
    this.deps.begins?.();
    this.deps.voice.converse(true);
    this.talk = screen.begin({
      pressed: () => this.pressed(),
      typing: () => this.become('correcting'),
      sending: () => this.send(),
      sent: () => this.work(),
      over: () => this.over(),
    });
    this.changed();
    this.listen();
    this.follow();
  }

  private over(): void {
    if (this.talk !== null) {
      this.talk = this.screen = null;
      this.asked = false;
      this.run += 1;
      this.settle(null);
      this.deps.voice.converse(false);
      this.changed();
    }
  }

  private pressed(): void {
    if (this.phase !== 'waiting') {
      this.listen();
    }
  }

  /** Never beside something that waits for his hand. */
  private listen(): void {
    const state = this.screen?.state() ?? 'idle';
    if (state !== 'idle' && state !== 'working') {
      this.phase = 'waiting';
      this.waits = Date.now();
      this.wait(state);
      return;
    }
    this.become('listening');
    this.run += 1; // one that is still closing is of no interest any more
    this.asked = true;
    this.talk?.listen(true);
  }

  /** The message goes with its last words; until then the ring stays closed. */
  private send(): void {
    this.phase = 'sending';
    this.talk?.show({ words: null, ring: 1 });
  }

  private pause(seconds: number): void {
    const wanted = this.deps.voice.setup?.listening.pause ?? 0;
    if (this.phase !== 'listening' || wanted === 0) {
      return;
    }
    const ring = Math.max(0, (seconds - RING_S) / (wanted - RING_S));
    if (ring >= 1) {
      this.send();
      this.talk?.send();
    } else {
      this.talk?.show({ words: null, ring });
    }
  }

  private ended(end: DictationEnd): void {
    if (this.phase === 'sending' && end.kind === 'finished') {
      this.listen(); // there was nothing to send after all
    } else if (this.phase === 'listening' || this.phase === 'sending') {
      this.end(); // a minute without a word, another window, a microphone that was pulled out
    }
  }

  /** A message is on its way. */
  private work(): void {
    if (this.asked) {
      this.talk?.listen(false); // it was to go on again
    }
    this.goOnFrom(Date.now());
  }

  private goOnFrom(since: number): void {
    this.since = since;
    this.done = null;
    this.become('working');
    this.follow();
  }

  private wait(state: Exclude<ScreenState, 'idle' | 'working'>): void {
    if (this.phase === 'correcting') {
      return;
    }
    const { words, voice } = this.deps;
    const before = this.phase;
    this.choosing = state === 'choosing';
    this.waits = before === 'waiting' ? this.waits : Date.now();
    this.become('waiting', state === 'question' ? words.answer : state === 'approval' ? words.decide : null);
    if (before === 'listening' || before === 'sending') {
      this.talk?.listen(false);
    }
    // What he opened himself needs no word.
    if (before !== 'waiting' && state !== 'choosing' && this.busy && Date.now() - this.announced >= AGAIN_MS) {
      this.announced = Date.now();
      voice.announce(this.said);
    }
  }

  /** While the chat works or the voice reads: what stands in the field. After it: the microphone. */
  private goOn(): void {
    const { voice, words } = this.deps;
    this.become('working', voice.reading ? words.speaks : words.works);
    if (!this.busy && !voice.reading) {
      this.settle(() => (this.done !== null && this.done - this.since > LONG_MS ? this.become('resting', words.goOn) : this.listen()));
    }
  }

  /** What he waited at is gone: when he was seen last. A card can go by itself, with nobody in the room. */
  private seen(): number {
    const hand = this.deps.hand();
    return this.choosing ? Date.now() : hand >= this.waits ? hand : this.since;
  }

  private become(phase: Phase, words: string | null = null): void {
    this.settle(null);
    this.phase = phase;
    this.asked = false;
    this.talk?.show({ words, ring: 0 });
  }

  private settle(then: (() => void) | null): void {
    clearTimeout(this.settling ?? undefined);
    this.settling = then === null ? null : setTimeout(then, SETTLE_MS);
  }

  private changed(): void {
    [...this.listeners].forEach((listener) => listener());
  }
}
