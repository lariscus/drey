/** The voice of the main side: what was chosen, whether it can speak, and the sentence it says. One sentence at a time. */
import { stat } from 'node:fs/promises';
import path from 'node:path';
import type { SpeakResult, VoiceFault, VoiceSetup } from '../shared/voice';
import type { Choice, ChoiceStore } from './choice-store';
import { readModel, voiceFile, type VoiceModel } from './model-folder';
import type { SpeechFiles, SpeechProgram } from './speech-program';

interface Ready {
  readonly setup: VoiceSetup;
  /** What a run needs; null while something is missing. */
  readonly files: SpeechFiles | null;
}

const stopped: SpeakResult = { kind: 'stopped' };

export class VoiceService {
  /** Kept while it is ready; what is missing is looked at again each time. */
  private ready: Promise<Ready> | null = null;
  private saying: AbortController | null = null;

  constructor(
    private readonly store: ChoiceStore,
    private readonly program: SpeechProgram,
  ) {}

  async setup(): Promise<VoiceSetup> {
    return (await this.look()).setup;
  }

  async choose(change: { readonly program?: string; readonly model?: string; readonly voice?: string }): Promise<VoiceSetup> {
    this.stop();
    if (change.voice !== undefined && !(await this.setup()).voices.includes(change.voice)) {
      return this.setup();
    }
    await this.store.set(change.program === undefined ? change : { ...change, checked: null });
    this.ready = null;
    return this.setup();
  }

  /** Says `text`; a sentence that is still said ends. A failure is looked into: its reason may be a missing file. */
  async speak(text: string, onSound: (samples: Buffer) => void): Promise<SpeakResult | { readonly kind: 'fault'; readonly fault: VoiceFault }> {
    this.stop();
    const saying = (this.saying = new AbortController());
    const { files, setup } = await this.look();
    if (saying.signal.aborted) {
      return stopped;
    }
    if (files === null) {
      return { kind: 'fault', fault: setup.fault ?? 'no_program' };
    }
    const result = await this.program.speak(files, text, onSound, saying.signal);
    if (result.kind === 'failed') {
      await this.store.set({ checked: null }).catch(() => undefined);
      this.ready = null;
      const { fault } = await this.setup();
      return fault === null ? result : { kind: 'fault', fault };
    }
    return result;
  }

  stop(): void {
    this.saying?.abort();
    this.saying = null;
  }

  async end(): Promise<void> {
    this.stop();
    await this.program.end();
  }

  private look(): Promise<Ready> {
    const looking = (this.ready ??= this.lookNow());
    void looking.then(
      ({ files }) => (files === null && this.ready === looking ? (this.ready = null) : undefined),
      () => (this.ready = null),
    );
    return looking;
  }

  private async lookNow(): Promise<Ready> {
    const choice = await this.store.get();
    const model = choice.model === null ? 'no_model' : await readModel(choice.model);
    const voices = typeof model === 'string' ? [] : model.voices;
    const voice = choice.voice !== null && voices.includes(choice.voice) ? choice.voice : (voices[0] ?? null);
    const fault = (await this.programFault(choice, typeof model === 'string')) ?? (typeof model === 'string' ? model : null);
    const setup: VoiceSetup = { program: choice.program, model: choice.model, voices, voice, fault };
    if (fault !== null || choice.program === null || choice.model === null || voice === null) {
      return { setup, files: null };
    }
    const description = await this.store.write('model.yaml', (model as VoiceModel).description);
    return { setup, files: { program: choice.program, folder: choice.model, description, voice: voiceFile(choice.model, voice) } };
  }

  private async programFault({ program, model, checked }: Choice, withoutModel: boolean): Promise<VoiceFault | null> {
    if (program === null) {
      return 'no_program';
    }
    if (!(await stat(program).then((info) => info.isFile(), () => false))) {
      return 'program_gone';
    }
    if (checked !== program) {
      if (!(await this.program.fits(program, withoutModel || model === null ? path.dirname(program) : model))) {
        return 'program_wrong';
      }
      await this.store.set({ checked: program });
    }
    return null;
  }
}
