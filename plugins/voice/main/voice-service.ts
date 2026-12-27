/**
 * The voice of the main side: which files read which language, whether they can speak, and the sentence that is said.
 * One sentence at a time.
 */
import { forGermanVoice } from '../shared/respell';
import type { SpokenLanguage } from '../shared/spoken-words';
import type { ListeningLanguage, ListeningSetup, SendPause } from '../shared/listening';
import { SPEEDS, type SpeakResult, type VoiceFault } from '../shared/voice';
import { LANGUAGES, programFaultOf, readsOwn, type InstallEnd, type LanguageSetup, type LanguageState, type OwnUse, type VoiceChoice, type VoiceSetup } from '../shared/voice-setup';
import { isBothVoice, type BothReader, type BothSaid, type PassedOn } from './both/both-reader';
import { briskSound } from './brisk-sound';
import type { Choice, ChoiceStore } from './choice-store';
import type { Languages } from './languages';
import { localDescription, voiceFile } from './model-folder';
import { OwnFilesReader, type OwnFiles } from './own-files';
import { FIRST_START_MS, type SpeechFiles, type SpeechProgram } from './speech-program';
import { DESCRIPTIONS } from './voice-descriptions';
import { bytesOf, type VoiceList } from './voice-list';

export interface VoiceServiceDeps {
  readonly store: ChoiceStore;
  readonly program: SpeechProgram;
  readonly languages: Languages;
  readonly list: VoiceList;
  readonly recognition: { state(): Promise<Omit<ListeningSetup, 'language' | 'pause'>> };
  readonly both: BothReader;
  /** Whether Drey can install a language on this system. */
  readonly installable: boolean;
}

export interface VoiceChange {
  readonly program?: string;
  readonly model?: string;
  readonly own?: OwnUse;
  readonly speed?: number;
  readonly listens?: ListeningLanguage;
  readonly pause?: SendPause;
}

type Fault = { readonly kind: 'fault'; readonly fault: VoiceFault };

const stopped: SpeakResult = { kind: 'stopped' };
const other = (language: SpokenLanguage): SpokenLanguage => (language === 'de' ? 'en' : 'de');
/** Why no installed language reads. */
const unread = (states: readonly LanguageState[]): VoiceFault => states.map(programFaultOf).find((fault) => fault !== null) ?? 'no_voice';
const chosen = (choices: readonly VoiceChoice[], wanted: string | null): string | null =>
  (choices.find(({ id }) => id === wanted) ?? choices.find(({ id }) => /anna/i.test(id)) ?? choices[0])?.id ?? null;

/** What reads a language: the voice for both where it was chosen or nothing else is there. */
const readingVoice = (alone: string | null, both: readonly VoiceChoice[], wanted: string | null): string | null => both.find(({ id }) => id === wanted)?.id ?? alone ?? both[0]?.id ?? null;

export class VoiceService {
  /** Kept while the own files are ready; what is missing is looked at again each time. */
  private ready: Promise<OwnFiles> | null = null;
  /** What was seen last, ready or not: enough to tell how far a download is. */
  private seen: OwnFiles | null = null;
  private saying: AbortController | null = null;
  private readonly ownFiles: OwnFilesReader;

  constructor(private readonly deps: VoiceServiceDeps) {
    this.ownFiles = new OwnFilesReader(deps.store, deps.program);
  }

  /** `again`: looks at own files that could not speak once more, which can start their program. */
  async setup(again = true): Promise<VoiceSetup> {
    const { store, list, installable } = this.deps;
    const choice = await store.get();
    const own = (again ? null : this.seen) ?? (await this.look(choice));
    const { both } = this.deps;
    const voices = await both.voices(choice);
    const alone = await Promise.all(LANGUAGES.map((language) => this.language(language, choice, own)));
    const [de, en] = alone.map((one, index) => ({ ...one, choices: [...one.choices, ...voices], voice: readingVoice(one.voice, voices, choice.both[LANGUAGES[index]!]) }));
    // A folder that holds voices for both languages alone lacks nothing.
    const asked = choice.own !== 'none' || choice.program !== null || (choice.model !== null && voices.length < 2);
    const reads = alone.some(({ voice }) => voice !== null) || (voices.length > 0 && !both.ended);
    return {
      installable,
      languages: { de: de!, en: en! },
      program: choice.program,
      model: choice.model,
      own: choice.own,
      ownFault: asked ? own.fault : null,
      takes: { de: bytesOf(list.languages.de.files), en: bytesOf(list.languages.en.files), program: list.program.bytes },
      speed: choice.speed,
      listening: { ...(await this.deps.recognition.state()), language: choice.listens, pause: choice.pause },
      both: await both.setup(),
      fault: reads ? null : both.ended ? 'both_ended' : asked && own.fault !== null ? own.fault : unread([de!, en!]),
    };
  }

  async choose(change: VoiceChange): Promise<VoiceSetup> {
    this.stop();
    if (change.speed !== undefined && !SPEEDS.includes(change.speed)) {
      return this.setup();
    }
    await this.deps.store.set(change.program === undefined ? change : { ...change, checked: null });
    this.ready = this.seen = null;
    if (change.program !== undefined || change.model !== undefined) {
      await this.useOwnFirst();
    }
    return this.setup();
  }

  async chooseVoice(language: SpokenLanguage, voice: string): Promise<VoiceSetup> {
    this.stop();
    const { languages } = await this.setup();
    if (languages[language].choices.some(({ id }) => id === voice)) {
      const { voices, both } = await this.deps.store.get();
      const forBoth = isBothVoice(voice);
      await this.deps.store.set({ both: { ...both, [language]: forBoth ? voice : null }, ...(forBoth ? {} : { voices: { ...voices, [language]: voice } }) });
    }
    return this.setup();
  }

  async install(language: SpokenLanguage): Promise<InstallEnd> {
    return this.deps.installable ? this.deps.languages.install(language) : 'ended';
  }

  /** The voice ends first: Windows keeps the files of a program that runs. */
  async remove(language: SpokenLanguage): Promise<InstallEnd> {
    this.stop();
    await this.deps.program.endSpeech();
    return this.deps.languages.remove(language);
  }

  /** An answer is on its way that will be read. `begins`: its first words are there, and what is said now belongs to it. */
  async prepare(begins: boolean): Promise<void> {
    const { both, store } = this.deps;
    if (begins) {
      both.begin();
    }
    const choice = await store.get();
    const reads = await Promise.all(LANGUAGES.map((language) => this.bothVoice(language, choice)));
    if (reads.some((voice) => voice !== null)) {
      await both.prepare(reads.some((voice) => voice?.alone === true));
    }
  }

  /**
   * Says `text`; a sentence that is still said ends. A failure is looked into: its reason may be a missing file.
   * `passedOn`: the voice for both languages does not say it, for a reason to tell, and another one does.
   */
  async speak(text: string, language: SpokenLanguage, onSound: (samples: Buffer) => void, passedOn: (why: PassedOn) => void = () => undefined): Promise<SpeakResult | Fault> {
    this.stop();
    const saying = (this.saying = new AbortController());
    const choice = await this.deps.store.get();
    const said = await this.sayBoth(text, language, choice, { onSound, signal: saying.signal });
    if (said === 'said' || said === 'stopped') {
      return { kind: said };
    }
    const reader = await this.reader(language, choice);
    if (saying.signal.aborted) {
      return stopped;
    }
    if ('fault' in reader) {
      return { kind: 'fault', fault: this.deps.both.ended ? 'both_ended' : said === 'unsaid' ? 'both_unsaid' : reader.fault };
    }
    if (said !== 'others') {
      passedOn(said);
    }
    const shape = briskSound(choice.speed, onSound);
    const result = await this.deps.program.speak(reader.files, language === 'de' ? forGermanVoice(text) : text, shape.take, saying.signal);
    if (result.kind === 'said') {
      shape.end();
    }
    return result.kind === 'failed' ? this.lookInto(result, reader) : result;
  }

  stop(): void {
    this.saying?.abort();
    this.saying = null;
  }

  /** The computer goes to sleep. */
  async sleep(): Promise<void> {
    this.stop();
    await this.deps.both.sleep();
  }

  async end(): Promise<void> {
    this.stop();
    await this.deps.languages.cancel();
    await Promise.all([this.deps.program.end(), this.deps.both.close()]);
  }

  /** Says it with the voice for both languages, where that one reads this language; `others`: it does not. */
  private async sayBoth(text: string, language: SpokenLanguage, choice: Choice, { onSound, signal }: { onSound(samples: Buffer): void; readonly signal: AbortSignal }): Promise<BothSaid> {
    const { both } = this.deps;
    const reads = await this.bothVoice(language, choice);
    const voice = reads === null ? null : await both.voice(reads.id, choice);
    if (reads === null || voice === null) {
      return signal.aborted ? 'stopped' : 'others';
    }
    const shape = briskSound(choice.speed, onSound);
    const said = await both.say({ text, answer: language, voice, alone: reads.alone }, shape.take, signal);
    if (said === 'said') {
      shape.end();
    }
    return said;
  }

  /** The voice for both languages that reads this language, and whether nothing else could; null: another voice reads it. */
  private async bothVoice(language: SpokenLanguage, choice: Choice): Promise<{ readonly id: string; readonly alone: boolean } | null> {
    const voices = await this.deps.both.voices(choice);
    if (voices.length === 0) {
      return null;
    }
    const own = await this.readerOf(language, choice);
    const id = readingVoice(own === null || 'fault' in own ? null : '', voices, choice.both[language]);
    return id === null || id === '' ? null : { id, alone: 'fault' in (await this.reader(language, choice)) };
  }

  /** Own files read everything as soon as they fit, where nothing else can read. */
  private async useOwnFirst(): Promise<void> {
    const choice = await this.deps.store.get();
    const states = await Promise.all(LANGUAGES.map((language) => this.deps.languages.state(language)));
    if (choice.own === 'none' && states.every(({ state }) => state !== 'installed') && (await this.look(choice)).fault === null) {
      await this.deps.store.set({ own: 'all' });
    }
  }

  private async lookInto(result: SpeakResult, reader: Reader): Promise<SpeakResult | Fault> {
    if (!reader.own) {
      if (await this.deps.program.fits(reader.files.program, reader.files.folder, FIRST_START_MS)) {
        return result;
      }
      this.deps.languages.refuse('blocked');
      return { kind: 'fault', fault: await this.unread() };
    }
    await this.deps.store.set({ checked: null }).catch(() => undefined);
    this.ready = null;
    const { fault } = await this.look(await this.deps.store.get());
    return fault === null ? result : { kind: 'fault', fault };
  }

  /** What reads an answer of this language: its own files or the installed ones, else what reads the other one. */
  private async reader(language: SpokenLanguage, choice: Choice): Promise<Reader | { readonly fault: VoiceFault }> {
    const first = await this.readerOf(language, choice);
    if (first !== null) {
      return first;
    }
    return (await this.readerOf(other(language), choice)) ?? { fault: await this.unread() };
  }

  private async unread(): Promise<VoiceFault> {
    return unread(await Promise.all(LANGUAGES.map((language) => this.deps.languages.state(language))));
  }

  private async readerOf(language: SpokenLanguage, choice: Choice): Promise<Reader | { readonly fault: VoiceFault } | null> {
    if (readsOwn(choice.own, language)) {
      const { fault, choices, description } = await this.look(choice);
      const voice = chosen(choices, choice.voices[language]);
      if (fault !== null || description === null || voice === null || choice.program === null || choice.model === null) {
        return { fault: fault ?? 'no_program' };
      }
      return { own: true, files: { program: choice.program, folder: choice.model, description, voice: voiceFile(choice.model, voice) } };
    }
    const { languages, list, store } = this.deps;
    const found = await languages.files(language);
    if (found === null || !(await languages.trusted())) {
      return null;
    }
    const listed = list.languages[language];
    const description = await store.write(`${listed.folder}.yaml`, localDescription(DESCRIPTIONS[language], found.folder).text);
    return { own: false, files: { ...found, description, voice: voiceFile(found.folder, chosen(listed.voices, choice.voices[language])!) } };
  }

  private async language(language: SpokenLanguage, choice: Choice, own: OwnFiles): Promise<LanguageSetup> {
    const state = await this.deps.languages.state(language);
    const installed = state.state === 'installed' && state.fault === null ? this.deps.list.languages[language].voices : [];
    const choices = readsOwn(choice.own, language) ? (own.fault === null ? own.choices : []) : installed;
    return { ...state, choices, voice: chosen(choices, choice.voices[language]) };
  }

  private look(choice: Choice): Promise<OwnFiles> {
    const looking = (this.ready ??= this.ownFiles.look(choice));
    void looking.then(
      (own) => {
        if (this.ready === looking) {
          this.seen = own;
          this.ready = own.fault === null ? looking : null;
        }
      },
      () => (this.ready = null),
    );
    return looking;
  }
}

interface Reader {
  /** The user's own files, not those Drey installed. */
  readonly own: boolean;
  readonly files: SpeechFiles;
}
