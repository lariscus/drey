import { SecretSettings } from '../../packages/drey-service/src/config-secrets';
import { FileConfigStore } from '../../packages/drey-service/src/file-config';
import type { SharedSettings } from '../../packages/drey-service/src/part-settings';
import type { SecretSetting } from '../../shared/plugin-api';

/** One thing after the other, whatever became of the one before. */
export class Turns {
  private last: Promise<unknown> = Promise.resolve();

  next<T>(work: () => Promise<T>): Promise<T> {
    const turn = this.last.then(work);
    this.last = turn.catch(() => undefined);
    return turn;
  }
}

/**
 * The service's settings file while Drey writes it. Each call reads the file anew, and all of this Drey's take turns:
 * a copy kept in between would put back what another one wrote, the service among them.
 */
export class HomeFile implements SharedSettings {
  private readonly secretKeys: SecretSettings;
  private readonly received = new Set<string>();
  private over = false;

  constructor(
    private readonly file: string,
    private readonly secrets: readonly SecretSetting[],
    private readonly turns: Turns,
    /** Makes a write when it may be made; at once by default. */
    private readonly whenFree: (write: () => Promise<void>) => Promise<void> = (write) => write(),
  ) {
    this.secretKeys = new SecretSettings(secrets);
  }

  get<T>(key: string): Promise<T | undefined> {
    return this.turns.next(() => this.store().get<T>(key));
  }

  all(): Promise<Readonly<Record<string, unknown>>> {
    return this.turns.next(() => this.store().all());
  }

  set<T>(key: string, value: T): Promise<void> {
    return this.setMany([[key, value]]);
  }

  setMany(entries: readonly (readonly [string, unknown])[]): Promise<void> {
    entries.filter(([key]) => this.secretKeys.carries(key)).forEach(([key]) => this.received.add(key));
    return this.write((store) => store.setMany(entries));
  }

  delete(key: string): Promise<void> {
    return this.write((store) => store.delete(key));
  }

  secretsReceived(): boolean {
    return this.received.size > 0;
  }

  secretReceived(key: string): boolean {
    return this.received.has(key);
  }

  /** From here on nothing is written: the service that starts now has the file. */
  end(): void {
    this.over = true;
  }

  private write(work: (store: FileConfigStore) => Promise<void>): Promise<void> {
    return this.whenFree(() => this.turns.next(() => (this.over ? Promise.reject(new Error('the service starts already, its settings go over the connection')) : work(this.store()))));
  }

  private store(): FileConfigStore {
    return new FileConfigStore(this.file, this.secrets);
  }
}
