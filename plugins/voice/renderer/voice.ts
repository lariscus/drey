/**
 * The voice of the window: whether answers are read aloud, how far the answer on screen is read, and what is still
 * missing. The button, the settings and the command all speak to it; it knows no conversation and no element.
 */
import type { ScreenAnswer } from '../../../shared/plugin-api/renderer';
import { spokenPieces } from '../shared/spoken.js';
import { languageOf, wordsIn, type SpokenLanguage } from '../shared/spoken-words.js';
import { LANGUAGES, type VoiceSetup } from '../shared/voice-setup.js';
import type { Speaker } from './speaker.js';

export interface VoiceDeps {
  speaker(voice: { changed(): void; failed(words: string): void }): Speaker;
  /** The main side's view of what was chosen. */
  setup(): Promise<VoiceSetup>;
  /** Keeps the switch on this computer. */
  keep(on: boolean): void;
  tell(words: string): void;
  /** It could not go on reading. */
  silent?(): void;
}

export class Voice {
  private readonly speaker: Speaker;
  private readonly listeners = new Set<() => void>();
  private isOn = false;
  /** A conversation by voice runs: its answers are read, whatever the switch says. */
  private talking = false;
  private found: VoiceSetup | null = null;
  /** What each conversation on screen shows now; there may be one in a panel and one in a tab. */
  private readonly screens = new Map<object, ScreenAnswer | null>();
  /** The one that got a new answer last: it is read. */
  private current: object | null = null;
  /** How many pieces of its answer were handed on. */
  private said = 0;
  /** The language of its answer, from its first finished sentence on; null before. */
  private language: SpokenLanguage | null = null;
  /** The language of the answer that was read last. */
  private last: SpokenLanguage | null = null;
  /** The language whose sample is spoken. */
  private tried: SpokenLanguage | null = null;
  /** Somebody dictates: an answer that comes meanwhile is not read. */
  private hushed = false;
  /** What `reading` was when it was last told. */
  private told = false;

  constructor(private readonly deps: VoiceDeps) {
    this.speaker = deps.speaker({ changed: () => this.changed(), failed: (words) => this.failed(words) });
  }

  get on(): boolean {
    return this.isOn || this.talking;
  }

  get speaking(): boolean {
    return this.speaker.speaking;
  }

  /** From the first words of an answer that is read to its last sound, also while the next sentence is still written. */
  get reading(): boolean {
    return this.speaking || (this.on && this.found?.fault == null && this.said !== Infinity && this.onScreen()?.state === 'writing');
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
    this.know(await setup());
  }

  /** The main side tells of a change. */
  know(setup: VoiceSetup): void {
    this.found = setup;
    this.changed();
  }

  /** The one button: stops while it reads, else switches reading on or off. */
  press(): void {
    if (this.reading) {
      this.stop();
      return;
    }
    this.isOn = !this.on;
    this.talking = false;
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
      this.language = null;
      this.speaker.stop();
    }
    if (answer?.state === 'left' && before?.state !== 'left') {
      this.stop(); // he spoke, in whichever conversation
    } else if (answer !== null && this.on && screen === this.current) {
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

  /** Silent while somebody dictates; the answer on screen is not read afterwards either. */
  hush(on: boolean): void {
    this.hushed = on;
    if (on) {
      this.stop();
    }
  }

  /** A conversation by voice begins, or is over. Both times it is silent, and the answer on screen is behind him. */
  converse(on: boolean): void {
    this.talking = on;
    this.stop();
    this.changed();
  }

  /** Says that something waits for the user on the screen; `said`: his own words, for the language. */
  announce(said: string): void {
    if (this.on && this.found?.fault == null) {
      const language = this.languageFor(said);
      this.speaker.say(spokenPieces(wordsIn(language).decide, true, language), language);
    }
  }

  /** The language whose sample is heard now. */
  get trying(): SpokenLanguage | null {
    return this.speaking ? this.tried : null;
  }

  tryIt(language: SpokenLanguage): void {
    this.speaker.stop();
    this.tried = language;
    this.speaker.say(spokenPieces(wordsIn(language).sample, true, language), language);
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private onScreen(): ScreenAnswer | null {
    return this.current === null ? null : (this.screens.get(this.current) ?? null);
  }

  private read(answer: ScreenAnswer): void {
    if (this.hushed) {
      this.said = Infinity;
    }
    if (answer.state === 'left' || this.said === Infinity || this.found?.fault != null) {
      return;
    }
    const language = this.language ?? this.languageFor(answer.text);
    const pieces = spokenPieces(answer.text, answer.state === 'done', language);
    if (pieces.length > this.said) {
      this.language = this.last = language;
      this.tried = null;
      this.speaker.say(pieces.slice(this.said), language);
      this.said = pieces.length;
    }
  }

  /** Where the words do not tell: the language of the answer before, at the first one a language that can be read. */
  private languageFor(text: string): SpokenLanguage {
    return languageOf(text) ?? this.last ?? LANGUAGES.find((language) => this.found?.languages[language].voice != null) ?? 'en';
  }

  /** Told once: the rest of the answer is not tried. What is missing now turns the button grey. */
  private failed(words: string): void {
    this.said = Infinity;
    this.deps.tell(words);
    this.deps.silent?.();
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
