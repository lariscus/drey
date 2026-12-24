import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import { normalizePrograms, type ProgramEntry } from '../shared/settings';

/**
 * The programs chosen per extension, as the main side keeps them. The window shows them and asks for the dialog; it
 * never names a program itself.
 */
export class ProgramList {
  private entries: readonly ProgramEntry[] = [];
  readonly ready: Promise<void>;

  constructor(private readonly api: DreyPluginApi) {
    this.ready = this.ask('programs', undefined).then(
      () => undefined,
      () => undefined,
    );
  }

  get value(): readonly ProgramEntry[] {
    return this.entries;
  }

  programFor(extension: string): string | null {
    return this.entries.find((entry) => entry.extension === extension)?.program ?? null;
  }

  /** Opens the program dialog for `extension`; false when it is cancelled. */
  choose(extension: string): Promise<boolean> {
    return this.ask('chooseProgram', { extension });
  }

  async remove(extension: string): Promise<void> {
    await this.ask('removeProgram', { extension });
  }

  private async ask(method: string, payload: unknown): Promise<boolean> {
    const answer = await this.api.backend.invoke(method, payload);
    if (answer === null) {
      return false;
    }
    this.entries = normalizePrograms(answer);
    return true;
  }
}
