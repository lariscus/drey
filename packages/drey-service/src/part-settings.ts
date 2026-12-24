import type { ServicePart, ServicePartSettings } from '../../../shared/plugin-api/service-part';

/** The service's settings as the shell holds them: one store, a section for each part. */
export interface SharedSettings extends ServicePartSettings {
  /** Whether this process was given the secret under this key of the shared file. */
  secretReceived(key: string): boolean;
}

/** What stands before a part's keys in the shared file; nothing for the part that owns the home. */
export const partPrefixOf = (part: Pick<ServicePart, 'id' | 'ownsHome'>): string => (part.ownsHome === true ? '' : `part.${part.id}.`);

/** Whether one of the secrets the part names was given; another part's say nothing to it. */
export const ownSecretsReceived = (whole: Pick<SharedSettings, 'secretReceived'>, part: Pick<ServicePart, 'id' | 'ownsHome' | 'secrets'>): boolean =>
  (part.secrets ?? []).some(({ key }) => whole.secretReceived(partPrefixOf(part) + key));

/** One part's section of the service's settings: its keys lie in the shared file as `part.<id>.<key>`. */
export class PartSettings implements ServicePartSettings {
  private readonly prefix: string;

  constructor(
    private readonly whole: SharedSettings,
    private readonly part: Pick<ServicePart, 'id' | 'secrets'>,
  ) {
    this.prefix = partPrefixOf({ id: part.id });
  }

  get<T>(key: string): Promise<T | undefined> {
    return this.whole.get<T>(this.prefix + key);
  }

  async all(): Promise<Readonly<Record<string, unknown>>> {
    const own = Object.entries(await this.whole.all()).filter(([key]) => key.startsWith(this.prefix));
    return Object.fromEntries(own.map(([key, value]) => [key.slice(this.prefix.length), value]));
  }

  set<T>(key: string, value: T): Promise<void> {
    return this.whole.set(this.prefix + key, value);
  }

  setMany(entries: readonly (readonly [string, unknown])[]): Promise<void> {
    return this.whole.setMany(entries.map(([key, value]) => [this.prefix + key, value] as const));
  }

  delete(key: string): Promise<void> {
    return this.whole.delete(this.prefix + key);
  }

  secretsReceived(): boolean {
    return ownSecretsReceived(this.whole, this.part);
  }
}
