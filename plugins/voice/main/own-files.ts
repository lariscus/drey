/** The user's own program and model folder: whether they can speak, and with which voices. Drey never writes there. */
import { stat } from 'node:fs/promises';
import path from 'node:path';
import type { VoiceFault } from '../shared/voice';
import type { VoiceChoice } from '../shared/voice-setup';
import type { Choice, ChoiceStore } from './choice-store';
import { readModel } from './model-folder';
import type { SpeechProgram } from './speech-program';

export interface OwnFiles {
  readonly fault: VoiceFault | null;
  readonly choices: readonly VoiceChoice[];
  /** The model's description for the program; null while something is missing. */
  readonly description: string | null;
}

export class OwnFilesReader {
  constructor(
    private readonly store: ChoiceStore,
    private readonly program: Pick<SpeechProgram, 'fits'>,
  ) {}

  async look(choice: Choice): Promise<OwnFiles> {
    const model = choice.model === null ? 'no_model' : await readModel(choice.model);
    const unread = typeof model === 'string';
    const fault = (await this.programFault(choice, unread)) ?? (unread ? model : null);
    return {
      fault,
      choices: unread ? [] : model.voices.map((id) => ({ id, label: id })),
      description: unread || fault !== null ? null : await this.store.write('model.yaml', model.description),
    };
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
