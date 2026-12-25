/**
 * The voice of the window: whether answers are read aloud, how far the answer on screen is read, and what is still
 * missing. The button, the settings and the command all speak to it; it knows no conversation and no element.
 */
import type { ScreenAnswer } from '../../../shared/plugin-api/renderer';
import { spokenPieces } from '../shared/spoken.js';
import { wordsIn } from '../shared/spoken-words.js';
import type { VoiceSetup } from '../shared/voice.js';
import type { Speaker } from './speaker.js';

export interface VoiceDeps {
  speaker(voice: { changed(): void; failed(words: string): void }): Speaker;
  /** The main side's view of what was chosen. */
  setup(): Promise<VoiceSetup>;
  /** Keeps the switch on this computer. */
  keep(on: boolean): void;
  tell(words: string): void;
}

export class Voice {
  private readonly speaker: Speaker;
  private readonly listeners = new Set<() => void>();
  private isOn = false;
  private found: VoiceSetup | null = null;
  /** What each conversation on screen shows now; there may be one in a panel and one in a tab. */
  private readonly screens = new Map<object, ScreenAnswer | null>();
  /** The one that got a new answer last: it is read. */
  private current: object | null = null;
  /** How many pieces of its answer were handed on. */
  private said = 0;
  /** What `reading` was when it was last told. */
  private told = false;

  constructor(private readonly deps: VoiceDeps) {
    this.speaker = deps.speaker({ changed: () => this.changed(), failed: (words) => this.failed(words) });
  }

  get on(): boolean {
    return this.isOn;
  }

  get speaking(): boolean {
    return this.speaker.speaking;
  }

  /** From the first words of an answer that is read to its last sound, also while the next sentence is still written. */
  get reading(): boolean {
    return this.speaking || (this.isOn && this.found?.fault == null && this.said !== Infinity && this.onScreen()?.state === 'writing');
  }

  /** null until the main side answered. */
  get setup(): VoiceSetup | null {
    return this.found;
  }

  /** What was kept from the last time, and what is there to speak with. */
  start(on: boolean): Promise<void> {
    this.isOn = on;
    return this.look();
  }

  async look(setup: () => Promise<VoiceSetup> = () => this.deps.setup()): Promise<void> {
    this.found = await setup();
    this.changed();
  }

  /** The one button: stops while it reads, else switches reading on or off. */
  press(): void {
    if (this.reading) {
      this.stop();
      return;
    }
    this.isOn = !this.isOn;
    this.deps.keep(this.isOn);
    const answer = this.onScreen();
    if (this.isOn && answer !== null) {
      // An answer that is written now is read from its start; one that stands there was not asked for.
      this.said = answer.state === 'writing' ? 0 : Infinity;
      this.read(answer);
    }
    this.changed();
  }

  /** What a conversation shows now; null = no new answer. A new one, in whichever conversation, ends the one before. */
  hear(screen: object, answer: ScreenAnswer | null): void {
    const before = this.screens.get(screen) ?? null;
    this.screens.set(screen, answer);
    const other = answer?.no !== before?.no;
    if (other && (answer !== null || screen === this.current)) {
      this.current = screen;
      this.said = 0;
      this.speaker.stop();
    }
    if (answer?.state === 'left' && before?.state !== 'left') {
      this.stop(); // he spoke, in whichever conversation
    } else if (answer !== null && this.isOn && screen === this.current) {
      this.read(answer);
    }
    this.follow();
  }

  /** The conversation is closed. */
  leave(screen: object): void {
    this.screens.delete(screen);
    if (screen === this.current) {
      this.current = null;
      this.speaker.stop();
    }
    this.follow();
  }

  /** Silent at once; the rest of this answer is not read. */
  stop(): void {
    this.said = Infinity;
    this.speaker.stop();
    this.follow();
  }

  tryIt(): void {
    this.speaker.stop();
    const german = /german|deutsch/i.test(this.found?.model ?? '');
    this.speaker.say(spokenPieces(wordsIn(german ? 'de' : 'en').sample, true));
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private onScreen(): ScreenAnswer | null {
    return this.current === null ? null : (this.screens.get(this.current) ?? null);
  }

  private read(answer: ScreenAnswer): void {
    if (answer.state === 'left' || this.said === Infinity || this.found?.fault != null) {
      return;
    }
    const pieces = spokenPieces(answer.text, answer.state === 'done');
    this.speaker.say(pieces.slice(this.said));
    this.said = Math.max(this.said, pieces.length);
  }

  /** Told once: the rest of the answer is not tried. What is missing now turns the button grey. */
  private failed(words: string): void {
    this.said = Infinity;
    this.deps.tell(words);
    void this.look().catch(() => undefined);
  }

  /** Tells when reading began or ended without a sound that says so: a word more of an answer is no news. */
  private follow(): void {
    if (this.reading !== this.told) {
      this.changed();
    }
  }

  private changed(): void {
    this.told = this.reading;
    [...this.listeners].forEach((listener) => listener());
  }
}
