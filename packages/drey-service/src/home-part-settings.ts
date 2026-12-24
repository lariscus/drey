import type { ServicePart, ServicePartSettings } from '../../../shared/plugin-api/service-part';
import { ownSecretsReceived, type SharedSettings } from './part-settings';
import { HOME_OWNER_KEY, isShellKey, prefFieldOf } from './shell-keys';

/**
 * The settings of the part that owns the home: the shared file without a prefix, but the shell's keys stay the
 * shell's. The part may read them. A Drey older than the shell still sends the owner's preferences over that part's
 * channel, so a write of one is handed to the shell; a write of any other shell key is an error. With its first write
 * the home remembers it as its owner: from then on what lies there is known to be its own.
 */
export class HomePartSettings implements ServicePartSettings {
  constructor(
    private readonly whole: SharedSettings,
    private readonly part: Pick<ServicePart, 'id' | 'ownsHome' | 'secrets'>,
    private readonly setPreferences: (patch: Readonly<Record<string, unknown>>) => Promise<void>,
  ) {}

  get<T>(key: string): Promise<T | undefined> {
    return this.whole.get<T>(key);
  }

  all(): Promise<Readonly<Record<string, unknown>>> {
    return this.whole.all();
  }

  async set<T>(key: string, value: T): Promise<void> {
    await this.setMany([[key, value]]);
  }

  async setMany(entries: readonly (readonly [string, unknown])[]): Promise<void> {
    const preferences = entries.flatMap(([key, value]) => (prefFieldOf(key) === undefined ? [] : [[prefFieldOf(key)!, value] as const]));
    const own = entries.filter(([key]) => prefFieldOf(key) === undefined);
    own.forEach(([key]) => this.refuseShellKey(key));
    if (own.length > 0) {
      const noted = (await this.whole.get(HOME_OWNER_KEY)) !== undefined;
      await this.whole.setMany(noted ? own : [[HOME_OWNER_KEY, this.part.id], ...own]);
    }
    if (preferences.length > 0) {
      await this.setPreferences(Object.fromEntries(preferences));
    }
  }

  async delete(key: string): Promise<void> {
    this.refuseShellKey(key);
    await this.whole.delete(key);
  }

  secretsReceived(): boolean {
    return ownSecretsReceived(this.whole, this.part);
  }

  private refuseShellKey(key: string): void {
    if (isShellKey(key)) {
      throw new Error(`"${key}" is a setting of Drey Service itself, a part may only read it`);
    }
  }
}
