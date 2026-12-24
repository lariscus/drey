/**
 * The state file behind the store (req-541): read fresh on every call, changed through one queue so two
 * changes in the same process never lose each other's write.
 */
import type { CompanionFiles } from '../ports/companion-files';
import { parseCompanionState, serializeCompanionState, type CompanionState } from './companion-state';

/** A change's new state and what it hands back. */
export interface StateChange<T> {
  readonly state: CompanionState;
  readonly value: T;
}

export class CompanionStateFile {
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly files: CompanionFiles,
    private readonly path: string,
  ) {}

  async load(): Promise<CompanionState> {
    await this.queue.catch(() => undefined);
    return parseCompanionState(await this.files.read(this.path));
  }

  /** Applies `change` to the freshest state and writes the result; returns what `change` returned. A change that throws writes nothing. */
  update<T>(change: (state: CompanionState) => StateChange<T> | Promise<StateChange<T>>): Promise<T> {
    const next = this.queue.catch(() => undefined).then(async () => {
      const result = await change(parseCompanionState(await this.files.read(this.path)));
      await this.files.write(this.path, serializeCompanionState(result.state));
      return result.value;
    });
    this.queue = next;
    return next;
  }
}
