import type { DreyPluginApi } from '../../../../shared/plugin-api/renderer';
import type { TerminalProfile } from '../../shared/protocol';
import { TERMINAL_SETTINGS } from '../../shared/settings-keys';

/** An own profile as Settings → Terminal edits it; main reads the same shape (`main/profiles/own-profiles.ts`). */
export interface OwnProfile {
  readonly id: string;
  readonly name: string;
  readonly program: string;
  readonly args: string;
  readonly startIn: 'vault' | 'home' | 'folder';
  readonly folder: string;
  readonly env: string;
}

/** One word of a command line, quoted when it holds a space or a quote (the way `splitCommandLine` reads it back). */
export function quoteArg(arg: string): string {
  return arg === '' || /[\s"]/.test(arg) ? `"${arg.replace(/"/g, '\\"')}"` : arg;
}

function newId(): string {
  return Math.random().toString(36).slice(2, 10);
}

/**
 * The reads and writes of Settings → Terminal (req-601c): the plugin's
 * device config through `api.settings`, the profiles through main. Every
 * change ends in `changed`, so the page redraws and the panel follows.
 */
export class TerminalSettingsStore {
  /** Read-modify-write rounds run one after another: two quick field edits must not overwrite each other. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly api: DreyPluginApi,
    private readonly changed: () => void,
  ) {}

  profiles(refresh = false): Promise<readonly TerminalProfile[]> {
    return this.api.backend.invoke(refresh ? 'refresh' : 'profiles', null) as Promise<readonly TerminalProfile[]>;
  }

  async get<T>(key: string, fallback: T): Promise<T> {
    const value = await this.api.settings.get<T>(key);
    return value === undefined || value === null ? fallback : value;
  }

  /** Writes a key; `redraw: false` for a field edit, so leaving one field for the next keeps the focus. */
  async set(key: string, value: unknown, redraw = true): Promise<void> {
    await this.api.settings.set(key, value);
    if (redraw) {
      this.changed();
    }
  }

  async own(): Promise<OwnProfile[]> {
    const raw = await this.api.settings.get<unknown>(TERMINAL_SETTINGS.ownProfiles);
    return Array.isArray(raw) ? (raw as OwnProfile[]) : [];
  }

  setHidden(id: string, hidden: boolean): Promise<void> {
    return this.serial(() => this.setHiddenNow(id, hidden));
  }

  private async setHiddenNow(id: string, hidden: boolean): Promise<void> {
    const list = new Set(await this.get<string[]>(TERMINAL_SETTINGS.hiddenProfiles, []));
    if (hidden) {
      list.add(id);
    } else {
      list.delete(id);
    }
    await this.set(TERMINAL_SETTINGS.hiddenProfiles, [...list]);
  }

  private serial<T>(round: () => Promise<T>): Promise<T> {
    const next = this.queue.then(round, round);
    this.queue = next.catch(() => undefined);
    return next;
  }

  /** *Add profile*: a new own profile named `name`, started in the project folder. Returns its id. */
  addOwn(name: string, from?: TerminalProfile): Promise<string> {
    return this.serial(() => this.addOwnNow(name, from));
  }

  private async addOwnNow(name: string, from?: TerminalProfile): Promise<string> {
    const id = newId();
    const profile: OwnProfile = {
      id,
      name,
      program: from?.program ?? '',
      args: (from?.args ?? []).map(quoteArg).join(' '),
      startIn: 'vault',
      folder: '',
      env: '',
    };
    await this.set(TERMINAL_SETTINGS.ownProfiles, [...(await this.own()), profile]);
    return id;
  }

  updateOwn(id: string, patch: Partial<Omit<OwnProfile, 'id'>>): Promise<void> {
    return this.serial(() => this.updateOwnNow(id, patch));
  }

  private async updateOwnNow(id: string, patch: Partial<Omit<OwnProfile, 'id'>>): Promise<void> {
    const list = (await this.own()).map((profile) => (profile.id === id ? { ...profile, ...patch } : profile));
    // Only a new start rule changes the rows (the folder row comes or goes).
    await this.set(TERMINAL_SETTINGS.ownProfiles, list, patch.startIn !== undefined);
  }

  removeOwn(id: string): Promise<void> {
    return this.serial(() => this.removeOwnNow(id));
  }

  private async removeOwnNow(id: string): Promise<void> {
    await this.set(
      TERMINAL_SETTINGS.ownProfiles,
      (await this.own()).filter((profile) => profile.id !== id),
    );
  }
}
