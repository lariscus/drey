import { refuseTaken } from '../../../../shared/taken-id';
import { warnInLog } from '../../services/log.service';
import { Injectable, signal } from '@angular/core';
import type { DefaultPromptRow, DefaultPromptSource, Unsubscribe } from '../../../../shared/plugin-api/renderer';

/** One row as the card draws it, with the source it came from (rows of two sources may share a key). */
export interface DefaultPromptEntry {
  readonly id: string;
  readonly row: DefaultPromptRow;
}

/**
 * req-847 (SDK 1.141): the sources of the *Default prompts* card in Settings → Assistant. The plugins that
 * own the texts register here — the Assistant its shipped defaults, the tickets plugin the persona copies
 * the owner edited; the card reads them all, prompts before profiles, each source in registration order.
 */
@Injectable({ providedIn: 'root' })
export class DefaultPromptsRegistry {
  private readonly sources = signal<readonly DefaultPromptSource[]>([]);
  /** Rises with every registration, so an open card reads again. */
  readonly version = signal(0);

  register(source: DefaultPromptSource): Unsubscribe {
    if (this.sources().some((entry) => entry.id === source.id)) {
      return refuseTaken(warnInLog, 'prompt source', source.id); // i18n-ignore: a log line's noun
    }
    this.sources.update((list) => [...list, source]);
    this.version.update((n) => n + 1);
    return () => {
      this.sources.update((list) => list.filter((entry) => entry !== source));
      this.version.update((n) => n + 1);
    };
  }

  /** Every source's rows; a source that fails gives none. */
  async rows(): Promise<readonly DefaultPromptEntry[]> {
    const read = await Promise.all(
      this.sources().map(async (source) => (await source.rows().catch(() => [] as readonly DefaultPromptRow[])).map((row) => ({ id: source.id, row }))),
    );
    const all = read.flat();
    return [...all.filter((entry) => entry.row.kind === 'prompt'), ...all.filter((entry) => entry.row.kind === 'profile')];
  }
}
