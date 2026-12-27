/**
 * Has the program of the voice for both languages ready to speak: checked, on the right graphics card, with its model
 * loaded. The card is measured before the first sentence it ever says.
 */
import { SAMPLE_RATE } from '../../shared/voice';
import { wordsIn } from '../../shared/spoken-words';
import type { BothFault } from '../../shared/voice-setup';
import type { ChoiceStore, MeasuredCard } from '../choice-store';
import { cardAmong, slowFault } from './both-card';
import type { BothFiles } from './both-files';
import type { BothPlaces, PlacedFiles } from './both-places';
import type { BothVoice } from './both-voice';
import type { VoiceDevice } from './devices';
import { readSpk } from './spk';

/** `full`: another program has the memory of the card. `left`: it was ended meanwhile, which is no failure. */
export type Loaded = 'ready' | 'full' | 'left' | 'failed';

export interface BothLoaderDeps {
  readonly store: Pick<ChoiceStore, 'get' | 'set'>;
  readonly places: BothPlaces;
  readonly voice: BothVoice;
  devices(program: string): Promise<readonly VoiceDevice[] | null>;
  /** What is known of the card, or wrong with it, is another. */
  changed(): void;
}

export const TELLING = { temperature: 0.9, seed: 42 } as const;

export class BothLoader {
  /** With what the program was started last. */
  files: BothFiles | null = null;
  private loading: Promise<Loaded> | null = null;
  private wrong: BothFault | null = null;
  /** Raised with each end from outside: what was begun before starts nothing after it. */
  private round = 0;

  constructor(private readonly deps: BothLoaderDeps) {}

  /** Why it cannot speak on this computer. */
  async fault(): Promise<BothFault | null> {
    return this.wrong ?? slowFault((await this.deps.store.get()).card);
  }

  /** `crowded`: also where little memory is free. Aborted, it starts nothing any more. Never rejects. */
  load(crowded: boolean, signal?: AbortSignal): Promise<Loaded> {
    if (this.loading !== null) {
      return crowded ? this.loading.then((loaded) => (loaded === 'full' ? this.load(true, signal) : loaded)) : this.loading;
    }
    const { round } = this;
    const over = (): boolean => signal?.aborted === true || round !== this.round;
    this.loading = this.open(crowded, over)
      .catch((): Loaded => 'failed')
      .then((loaded) => (loaded === 'failed' && over() ? 'left' : loaded))
      .finally(() => (this.loading = null));
    return this.loading;
  }

  /** Ends the program; the next sentence starts it again. */
  async leave(): Promise<void> {
    this.round += 1;
    await this.deps.voice.end();
  }

  /** Looks at the program and the card anew. */
  async again(): Promise<void> {
    await this.leave();
    if (this.loading !== null) {
      await this.loading; // it may have been before the start of the program
      await this.deps.voice.end();
    }
    this.wrong = this.files = null;
    await this.deps.store.set({ card: null });
  }

  private async open(crowded: boolean, over: () => boolean): Promise<Loaded> {
    const { voice, places, store } = this.deps;
    if (voice.alive && this.files !== null) {
      return (await voice.load(this.files)) ? 'ready' : 'failed';
    }
    const placed = await places.ready();
    if (placed === null) {
      return 'failed';
    }
    const { card } = await store.get();
    const devices = await this.deps.devices(placed.program);
    if (over()) {
      return 'left';
    }
    const found = cardAmong(devices, card, crowded);
    if (found.kind !== 'card') {
      return found.kind === 'full' ? 'full' : this.refuse(found.fault);
    }
    return this.start(placed, found.name, found.measured ? card : null);
  }

  private async start(placed: PlacedFiles, device: string, known: MeasuredCard | null): Promise<Loaded> {
    const { voice, store } = this.deps;
    const files = { ...placed, device };
    if (slowFault(known) !== null || !(await voice.load(files))) {
      return 'failed';
    }
    this.files = files;
    if (known !== null) {
      return 'ready';
    }
    const factor = await this.measure(files);
    if (factor === null) {
      return 'failed';
    }
    const card = { name: device, factor };
    await store.set({ card });
    this.deps.changed();
    if (slowFault(card) === null) {
      return 'ready';
    }
    await voice.end();
    return 'failed';
  }

  /**
   * The seconds it needs for one second of speech; null: it did not say the sentence. The first time does not count: the
   * card gets its programs then, which takes half a minute on a new computer.
   */
  private async measure(files: BothFiles): Promise<number | null> {
    return (await this.sample(files)) === null ? null : this.sample(files);
  }

  private async sample(files: BothFiles): Promise<number | null> {
    const voice = await readSpk(this.deps.places.anna);
    if (voice === null) {
      return null;
    }
    let bytes = 0;
    const begun = performance.now();
    const result = await this.deps.voice.speak(files, { ...TELLING, text: wordsIn('de').sample, language: 'german', voice }, (samples) => (bytes += samples.length), new AbortController().signal);
    return result.kind === 'said' && bytes > 0 ? (performance.now() - begun) / 1000 / (bytes / 2 / SAMPLE_RATE) : null;
  }

  private refuse(fault: BothFault): Loaded {
    this.wrong = fault;
    this.deps.changed();
    return 'failed';
  }
}
