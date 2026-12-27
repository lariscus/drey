/**
 * Reads answers with the voice for both languages, and says when somebody else has to. An answer is read by one voice:
 * where this one is not ready in time, the other one reads all of it. Once this one failed, it reads nothing until the
 * user tries it or Drey starts again.
 */
import path from 'node:path';
import { readingOf } from '../../shared/reading';
import type { SpokenLanguage } from '../../shared/spoken-words';
import type { BothSetup, CardCheck, InstallEnd, VoiceChoice } from '../../shared/voice-setup';
import type { Choice } from '../choice-store';
import { OneDrey } from '../one-drey';
import { away, busyOr } from '../voice-places';
import { bothBytes } from './both-list';
import { BothLoader, TELLING, type BothLoaderDeps } from './both-loader';
import { readSpk, spkLabel, spkNames } from './spk';
import { spokenParts } from './spoken-parts';

export interface BothReaderDeps extends BothLoaderDeps {
  /** What Windows knows of the graphics cards. */
  cards(): Promise<CardCheck>;
  /** How long the first sentence of an answer waits for the model. */
  readonly waitMs?: number;
}

/** `others`: somebody else reads this sentence. `ended`: the same, and it is told, once. */
export type BothSaid = 'said' | 'stopped' | 'others' | 'ended';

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

const WAIT_MS = 5_000;
/** The model's way with a sentence of two languages is calmer when it is held closer. */
const CALM = 0.6;
/** Another seed is another way to say a sentence: one that was refused is tried once more with it. */
const SECOND_SEED = 43;
/** So many answers in a row that it breaks off at such a sentence are a failure. */
const REFUSED = 3;

export class BothReader {
  private readonly loader: BothLoader;
  private readonly one: OneDrey;
  /** Who reads the answer that is read now; `open`: that is seen with its first sentence; `tried`: the same, with patience. */
  private answer: 'open' | 'tried' | 'this' | 'others' = 'open';
  private failure: 'none' | 'untold' | 'told' = 'none';
  private refused = 0;
  private check: Promise<CardCheck> | null = null;

  constructor(private readonly deps: BothReaderDeps) {
    this.loader = new BothLoader(deps);
    this.one = new OneDrey(this.folder);
  }

  /** It failed and is not tried now. */
  get ended(): boolean {
    return this.failure !== 'none';
  }

  /** null: there is none, and none to fetch. */
  async setup(): Promise<BothSetup | null> {
    const { list } = this.deps.places;
    const placed = await this.deps.places.placed();
    if (!placed && !list.offered) {
      return null;
    }
    const { card } = await this.deps.store.get();
    const check = placed ? { kind: 'fits' as const } : await (this.check ??= this.deps.cards());
    return { state: placed ? 'installed' : 'none', fault: placed ? await this.loader.fault() : null, check, card: card?.name ?? null, takes: bothBytes(list) };
  }

  /** The voices it can read with: the one it came with, and those in the user's model folder. A failure is told first. */
  async voices({ model }: Pick<Choice, 'model'>): Promise<readonly VoiceChoice[]> {
    if (!(await this.deps.places.placed()) || (this.failure !== 'untold' && (await this.loader.fault()) !== null)) {
      return [];
    }
    const own = model === null ? [] : await spkNames(path.resolve(model));
    return [{ id: ANNA, label: 'Anna', both: true }, ...own.map((name) => ({ id: `${OWN}${name}`, label: spkLabel(name), both: true as const }))];
  }

  /** The numbers of a voice of `voices`; null: it is gone since. */
  voice(id: string, { model }: Pick<Choice, 'model'>): Promise<Buffer | null> {
    const file = id === ANNA ? this.deps.places.anna : model === null ? null : path.join(path.resolve(model), path.basename(id.slice(OWN.length)));
    return file === null ? Promise.resolve(null) : readSpk(file);
  }

  /** What is said from now on belongs to another answer. */
  begin(): void {
    this.answer = 'open';
  }

  /** The user wants to hear it: it is tried again, and waited for. */
  tryAgain(): void {
    this.failure = 'none';
    this.refused = 0;
    this.answer = 'tried';
  }

  /** Loads the model, so that it is there with the first sentence. */
  async prepare(alone: boolean): Promise<void> {
    if (!this.ended && (await this.loader.load(alone)) === 'failed' && !this.ended) {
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

  async remove(): Promise<InstallEnd> {
    const end = await this.one.during(async (): Promise<InstallEnd> => {
      await this.loader.again();
      return away(this.folder).then((): InstallEnd => 'ended').catch(busyOr);
    });
    this.deps.changed();
    return end;
  }

  /** Looks at the card and the program again, and measures. */
  async measureAgain(): Promise<void> {
    await this.loader.again();
    this.tryAgain();
    this.deps.changed();
    await this.prepare(false);
  }

  /** Ends the program for good. */
  close(): Promise<void> {
    return this.deps.voice.close();
  }

  private get folder(): string {
    return path.dirname(path.dirname(this.deps.places.anna));
  }

  private async speak({ text, answer, voice, alone }: BothText, onSound: (samples: Buffer) => void, signal: AbortSignal): Promise<BothSaid> {
    const language = readingOf(text, answer);
    const how = { ...TELLING, language, voice, ...(language === 'auto' ? { temperature: CALM } : {}) };
    for (const part of spokenParts(text)) {
      let result = await this.deps.voice.speak(this.loader.files!, { ...how, text: part }, onSound, signal);
      if (result.kind === 'failed' && result.why === 'refused' && !signal.aborted) {
        result = await this.deps.voice.speak(this.loader.files!, { ...how, seed: SECOND_SEED, text: part }, onSound, signal);
      }
      if (result.kind === 'stopped') {
        return 'stopped';
      }
      if (result.kind === 'failed') {
        return result.why === 'refused' && !alone ? this.breakOff() : this.fail();
      }
    }
    this.refused = 0;
    return 'said';
  }

  /** The rest of this answer is for others; the next one is tried again. */
  private breakOff(): 'ended' {
    this.refused += 1;
    this.answer = 'others';
    return this.refused < REFUSED ? 'ended' : this.fail();
  }

  private fail(): 'ended' {
    this.failure = 'told';
    this.deps.changed();
    return 'ended';
  }
}

/** The result of `work`, unless it takes longer than `ms` or is stopped before. */
function soon<T>(work: Promise<T>, ms: number | null, signal: AbortSignal): Promise<T | 'late' | 'stopped'> {
  return new Promise((resolve) => {
    const late = ms === null ? undefined : setTimeout(() => give('late'), ms);
    const stop = (): void => give('stopped');
    const give = (result: T | 'late' | 'stopped'): void => {
      clearTimeout(late);
      signal.removeEventListener('abort', stop);
      resolve(result);
    };
    signal.addEventListener('abort', stop, { once: true });
    if (signal.aborted) {
      stop();
    }
    void work.then(give);
  });
}
