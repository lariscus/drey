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
  private answer: ScreenAnswer | null = null;
  /** The answer that is read, and how many of its pieces were handed on. */
  private no: number | null = null;
  private said = 0;

  constructor(private readonly deps: VoiceDeps) {
    this.speaker = deps.speaker({ changed: () => this.changed(), failed: (words) => this.failed(words) });
  }

  get on(): boolean {
    return this.isOn;
  }

  get speaking(): boolean {
    return this.speaker.speaking;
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

  /** The one button: stops while it speaks, else switches reading on or off. */
  press(): void {
    if (this.speaking) {
      this.stop();
      return;
    }
    this.isOn = !this.isOn;
    this.deps.keep(this.isOn);
    if (this.isOn && this.answer !== null) {
      // An answer that is written now is read from its start; one that stands there was not asked for.
      this.said = this.answer.state === 'writing' ? 0 : spokenPieces(this.answer.text, true).length;
      this.read(this.answer);
    }
    this.changed();
  }

  /** What is on screen now; null = nothing new, or no conversation. */
  hear(answer: ScreenAnswer | null): void {
    if ((answer?.no ?? null) !== this.no) {
      this.no = answer?.no ?? null;
      this.said = 0;
      this.speaker.stop();
    }
    this.answer = answer;
    if (answer !== null && this.isOn) {
      this.read(answer);
    }
  }

  /** Silent at once; the rest of this answer is not read. */
  stop(): void {
    this.said = Infinity;
    this.speaker.stop();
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

  private read(answer: ScreenAnswer): void {
    if (answer.state === 'left') {
      this.stop();
      return;
    }
    if (this.said === Infinity || this.found?.fault != null) {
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

  private changed(): void {
    [...this.listeners].forEach((listener) => listener());
  }
}
