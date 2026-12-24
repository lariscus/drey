import type { IndexState } from './swept-note-index';

/** One vault's index as a plugin keeps it. */
interface VaultIndexLike {
  readonly state: IndexState;
  readonly unread: readonly string[];
  readonly ignoresSome: boolean;
  isIgnored(path: string): boolean;
  requestRebuild(options?: { force?: boolean }): Promise<void>;
  ready(): Promise<boolean>;
  close(): void;
}

/** A plugin's indexes: one for each vault of the open workspace, none for any other. */
export class ShownIndexes<I extends VaultIndexLike> {
  private readonly byVault = new Map<string, I>();
  /** Null until a round over all vaults said which ones there are. */
  private shown: ReadonlySet<string> | null = null;

  constructor(private readonly make: (vaultId: string) => I) {}

  get(vaultId: string): I | undefined {
    return this.byVault.get(vaultId);
  }

  /** The vault's index, made on first touch. */
  of(vaultId: string): I {
    let index = this.byVault.get(vaultId);
    if (index === undefined) {
      index = this.make(vaultId);
      this.byVault.set(vaultId, index);
    }
    return index;
  }

  /** The index a saved or written note goes into; none when its vault was left while the note was read. */
  forNote(vaultId: string): I | undefined {
    return this.shown === null || this.shown.has(vaultId) ? this.of(vaultId) : this.byVault.get(vaultId);
  }

  /** From now on these vaults are the open ones: every other index is dropped at once. */
  show(vaultIds: readonly string[]): void {
    this.shown = new Set(vaultIds);
    for (const [id, index] of [...this.byVault]) {
      if (!this.shown.has(id)) {
        index.close();
        this.byVault.delete(id);
      }
    }
  }

  protected ids(): string[] {
    return [...this.byVault.keys()];
  }

  protected indexes(): readonly I[] {
    return [...this.byVault.values()];
  }

  requestRebuild(vaultId: string, options: { force?: boolean } = {}): Promise<void> {
    return this.of(vaultId).requestRebuild(options);
  }

  /** Whether the vault's first round is through. */
  state(vaultId: string): IndexState {
    return this.get(vaultId)?.state ?? 'building';
  }

  /** Waits for the vault's first round, starting it when none ran; false when the vault cannot be listed. */
  ready(vaultId: string): Promise<boolean> {
    return this.of(vaultId).ready();
  }

  /** The vault's folders and notes that could not be read; `''` for the vault itself. */
  unread(vaultId: string): readonly string[] {
    return this.get(vaultId)?.unread ?? [];
  }

  /** Whether git ignores something in one of the vaults. */
  ignoresSome(vaultIds: readonly string[]): boolean {
    return vaultIds.some((id) => this.get(id)?.ignoresSome === true);
  }

  /** Those of `notes` that git ignores: an open tab of one is left out like its file. */
  ignoredAmong<N extends { readonly vaultId: string; readonly path: string }>(notes: readonly N[]): N[] {
    return notes.filter(({ vaultId, path }) => this.get(vaultId)?.isIgnored(path) === true);
  }
}

/** What the rounds over all vaults need of {@link ShownIndexes}. */
interface AllVaults {
  show(vaultIds: readonly string[]): void;
  requestRebuild(vaultId: string, options: { force?: boolean }): Promise<void>;
}

/**
 * The round over all vaults, after a workspace switch or a refresh. What belongs to vaults that are gone is dropped
 * before the new ones are read, so no search finds notes of the workspace the owner left. Of overlapping rounds only
 * the last one counts: an older one may know the vaults of a workspace that is no longer open.
 */
export function shownVaultRounds(
  vaults: { listVaults(): Promise<readonly { readonly id: string }[]> },
  index: AllVaults,
  changed: () => void,
): (force: boolean) => Promise<void> {
  let latest = 0;
  let forced = false;
  return async (force) => {
    const mine = ++latest;
    forced ||= force;
    const ids = (await vaults.listVaults()).map((vault) => vault.id);
    if (mine !== latest) {
      return;
    }
    const options = { force: forced };
    forced = false;
    index.show(ids);
    changed();
    await Promise.all(ids.map((id) => index.requestRebuild(id, options)));
    changed();
  };
}

/** Places of one vault an answer names before it only counts the rest. */
const NAMED_PLACES = 3;

/** What the owner is told could not be read: a vault by its name, a folder or note below it. */
export function unreadNames(
  vaults: readonly { readonly id: string; readonly name: string }[],
  index: { unread(vaultId: string): readonly string[] },
  more: (count: number) => string,
): string[] {
  return vaults.flatMap(({ id, name }) => {
    const places = index.unread(id);
    if (places.includes('')) {
      return [name];
    }
    const named = places.slice(0, NAMED_PLACES).map((place) => `${name}/${place}`);
    return places.length > NAMED_PLACES ? [...named, more(places.length - NAMED_PLACES)] : named;
  });
}
