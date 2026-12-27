/**
 * Reads answers with the voice for both languages, and says when somebody else has to. An answer is read by one voice:
 * where this one is not ready in time, the other one reads all of it. Once this one failed, it reads nothing until the
 * user tries it or Drey starts again.
 */
import path from 'node:path';
import { readingOf } from '../../shared/reading';
import { SAMPLE_RATE } from '../../shared/voice';
import type { SpokenLanguage } from '../../shared/spoken-words';
import type { BothSetup, CardCheck, InstallEnd, InstallState, VoiceChoice } from '../../shared/voice-setup';
import type { Choice } from '../choice-store';
import { Installation, type InstallationDeps } from '../installation';
import { bothSet, offers, type BothList } from './both-list';
import { BothLoader, TELLING, type BothLoaderDeps } from './both-loader';
import { BothPlaces } from './both-places';
import { Pace } from './pace';
import { soon } from './soon';
import { readSpk, spkLabel, spkNames } from './spk';
import { spokenParts } from './spoken-parts';

export interface BothReaderDeps extends Omit<BothLoaderDeps, 'places'>, Pick<InstallationDeps, 'root' | 'loader' | 'unpack' | 'free'> {
  readonly list: BothList;
  /** What Windows knows of the graphics cards. */
  cards(): Promise<CardCheck>;
  /** Milliseconds by the clock. */
  now?(): number;
  /** How long the first sentence of an answer waits for the model. */
  readonly waitMs?: number;
}

/**
 * Why somebody else goes on, told once. `ended`: it failed and is not tried again by itself. `unsaid`: it cannot say a
 * sentence, the next answer is tried. `behind`: it does not keep up, and rests for a while.
 */
export type PassedOn = 'ended' | 'unsaid' | 'behind';
/** `others`: somebody else reads this sentence, without a word about it. */
export type BothSaid = 'said' | 'stopped' | 'others' | PassedOn;

export interface BothText {
  readonly text: string;
  /** The language of the whole answer. */
  readonly answer: SpokenLanguage;
  readonly voice: Buffer;
  /** Nobody else can read it. */
  readonly alone: boolean;
}

const ANNA = 'both:anna';
const OWN = 'both:own:';
export const isBothVoice = (id: string): boolean => id === ANNA || id.startsWith(OWN);

const NOTHING: InstallState = { state: 'none', fault: null, have: 0, total: 0, takes: 0 };

const WAIT_MS = 5_000;
/** The model's way with a sentence of two languages is calmer when it is held closer. */
const CALM = 0.6;
/** Another seed is another way to say a sentence: one that was refused is tried once more with it. */
const SECOND_SEED = 43;
/** So many answers in a row that it breaks off at such a sentence are a failure. */
const REFUSED = 3;

export class BothReader {
  private readonly loader: BothLoader;
  private readonly places: BothPlaces;
  private readonly installation: Installation;
  /** Who reads the answer that is read now; `open`: that is seen with its first sentence; `tried`: the same, with patience. */
  private answer: 'open' | 'tried' | 'this' | 'others' = 'open';
  private failure: 'none' | 'untold' | 'told' = 'none';
  private refused = 0;
  private check: Promise<CardCheck> | null = null;
  private readonly pace: Pace;

  constructor(private readonly deps: BothReaderDeps) {
    const { list, root, loader, unpack, changed, free } = deps;
    this.pace = new Pace(deps.now ?? Date.now);
    this.installation = new Installation({
      set: bothSet(list),
      root,
      loader,
      unpack,
      starts: (_folder, signal) => this.measures(signal),
      halt: () => this.loader.again(),
      changed,
      ...(free === undefined ? {} : { free }),
    });
    this.places = new BothPlaces(this.installation, list);
    this.loader = new BothLoader({ ...deps, places: this.places });
  }

  /** It failed and is not tried now. */
  get ended(): boolean {
    return this.failure !== 'none';
  }

  /** null: there is none, and none to fetch. */
  async setup(): Promise<BothSetup | null> {
    const { list, store, cards } = this.deps;
    if (!offers(list)) {
      return null;
    }
    const [state, unfit, { card }] = await Promise.all([this.state(), this.loader.fault(), store.get()]);
    const check = state.state === 'installed' ? { kind: 'fits' as const } : await (this.check ??= cards());
    return { ...state, unfit: state.state === 'installed' ? unfit : null, program: list.program.bytes, check, card: card?.name ?? null };
  }

  /** It is loaded or put in place now. */
  get working(): boolean {
    return this.installation.working;
  }

  /** Loads and installs. It reads both languages then, but for one that had another voice for both. */
  async install(): Promise<InstallEnd> {
    const before = await this.setup();
    if (before === null || before.check.kind === 'none' || before.check.kind === 'small') {
      return 'ended';
    }
    const end = await this.installation.install();
    if (end !== 'installed') {
      return end;
    }
    this.tryAgain();
    if (before.state !== 'installed') {
      const { both } = await this.deps.store.get();
      await this.deps.store.set({ both: { de: both.de ?? ANNA, en: both.en ?? ANNA } });
    }
    this.deps.changed();
    return end;
  }

  cancel(): Promise<void> {
    return this.installation.cancel();
  }

  tidy(): Promise<void> {
    return this.installation.tidy();
  }

  async discard(): Promise<InstallEnd> {
    return 'folder' in (await this.installation.ready()) ? this.remove() : this.installation.discard();
  }

  remove(): Promise<InstallEnd> {
    return this.installation.remove();
  }

  /** The voices it can read with: the one it came with, and those in the user's model folder. A failure is told first. */
  async voices({ model }: Pick<Choice, 'model'>): Promise<readonly VoiceChoice[]> {
    const { state, fault } = await this.state();
    if (state !== 'installed' || (this.failure !== 'untold' && (fault !== null || (await this.loader.fault()) !== null))) {
      return [];
    }
    const own = model === null ? [] : await spkNames(path.resolve(model));
    return [{ id: ANNA, label: 'Anna', both: true }, ...own.map((name) => ({ id: `${OWN}${name}`, label: spkLabel(name), both: true as const }))];
  }

  /** The numbers of a voice of `voices`; null: it is gone since. */
  voice(id: string, { model }: Pick<Choice, 'model'>): Promise<Buffer | null> {
    const file = id === ANNA ? this.places.anna : model === null ? null : path.join(path.resolve(model), path.basename(id.slice(OWN.length)));
    return file === null ? Promise.resolve(null) : readSpk(file);
  }

  /** What is said from now on belongs to another answer. */
  begin(): void {
    this.pace.next();
    this.answer = 'open';
  }

  /** The user wants to hear it: it is tried again, and waited for. */
  tryAgain(): void {
    this.failure = 'none';
    this.refused = 0;
    this.pace.again();
    this.answer = 'tried';
    this.deps.changed();
  }

  /** Loads the model, so that it is there with the first sentence. */
  async prepare(alone: boolean): Promise<void> {
    if (!this.ended && (alone || !this.pace.rests) && (await this.loader.load(alone)) === 'failed' && !this.ended) {
      this.failure = 'untold';
    }
  }

  /** Says a sentence. Stopped by `signal` it resolves at once, and `onSound` is not called any more. Never rejects. */
  async say(sentence: BothText, onSound: (samples: Buffer) => void, signal: AbortSignal): Promise<BothSaid> {
    if (this.failure === 'told' || (this.answer === 'others' && !sentence.alone)) {
      return 'others';
    }
    if (this.failure === 'untold') {
      return this.fail();
    }
    if (this.answer === 'open' && !sentence.alone && this.pace.rests) {
      this.answer = 'others';
      return this.pace.tell() ? 'behind' : 'others';
    }
    const patient = this.answer !== 'open' || sentence.alone;
    // An answer it began is not left to another voice because the memory got short in the middle.
    const loaded = await soon(this.loader.load(sentence.alone || this.answer === 'this'), patient ? null : (this.deps.waitMs ?? WAIT_MS), signal);
    if (loaded === 'stopped') {
      return 'stopped';
    }
    if (loaded === 'failed') {
      return this.fail();
    }
    if (loaded !== 'ready') {
      this.answer = 'others';
      return 'others';
    }
    this.answer = 'this';
    return this.speak(sentence, onSound, signal);
  }

  /** The computer goes to sleep. The program ends, so that waking up is no failure; a sentence is stopped before by its `signal`. */
  async sleep(): Promise<void> {
    if (this.installation.testing) {
      await this.installation.cancel();
    }
    await this.loader.leave();
  }

  /** Ends the program for good, and an installation that runs. */
  async close(): Promise<void> {
    await Promise.all([this.installation.cancel(), this.deps.voice.close()]);
  }

  /** The card is measured at the end of the installation: without that it is not through. */
  private async state(): Promise<InstallState> {
    const [state, unfit, { card }] = await Promise.all([offers(this.deps.list) ? this.installation.state() : NOTHING, this.loader.fault(), this.deps.store.get()]);
    return state.state === 'installed' && state.fault === null && unfit === null && card === null ? { ...state, state: 'stopped', have: state.total } : state;
  }

  /** The first start: says a sentence nobody hears, to see how fast the card is. What is wrong with the card is no fault of the files. */
  private async measures(signal: AbortSignal): Promise<boolean> {
    const stop = (): void => void this.deps.voice.end();
    signal.addEventListener('abort', stop, { once: true });
    await this.loader.again();
    const loaded = await this.loader.load(true, signal);
    signal.removeEventListener('abort', stop);
    const fault = await this.loader.fault();
    return loaded === 'ready' || (fault !== null && fault.kind !== 'blocked');
  }

  private async speak({ text, answer, voice }: BothText, onSound: (samples: Buffer) => void, signal: AbortSignal): Promise<BothSaid> {
    const language = readingOf(text, answer);
    const how = { ...TELLING, language, voice, ...(language === 'auto' ? { temperature: CALM } : {}) };
    const { speed } = await this.deps.store.get();
    let bytes = 0;
    const sound = (samples: Buffer): void => ((bytes += samples.length), onSound(samples));
    const begun = performance.now();
    for (const part of spokenParts(text)) {
      const before = bytes;
      let result = await this.deps.voice.speak(this.loader.files!, { ...how, text: part }, sound, signal);
      // One that was heard and then failed is not said twice in this voice.
      if (result.kind === 'failed' && result.why === 'refused' && bytes === before && !signal.aborted) {
        result = await this.deps.voice.speak(this.loader.files!, { ...how, seed: SECOND_SEED, text: part }, sound, signal);
      }
      if (result.kind === 'stopped') {
        return 'stopped';
      }
      if (result.kind === 'failed') {
        return result.why === 'refused' ? this.breakOff() : this.fail();
      }
    }
    this.refused = 0;
    this.pace.said((performance.now() - begun) / 1000, bytes / 2 / SAMPLE_RATE / speed);
    return 'said';
  }

  /** The rest of this answer is for others; the next one is tried again. */
  private breakOff(): PassedOn {
    this.refused += 1;
    this.answer = 'others';
    return this.refused < REFUSED ? 'unsaid' : this.fail();
  }

  private fail(): 'ended' {
    this.failure = 'told';
    this.deps.changed();
    return 'ended';
  }
}
