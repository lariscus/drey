/**
 * What an answer of the vault tools says is missing from it. Only counts and the names of vaults the caller may
 * know: a folder or note that is closed to him (*Private*, *Deny*, *Never read*) is left out of the counts too, so
 * nothing tells him that it is there.
 */
import { unreadNote } from '../swept-note-index';
import { isUnder, type ScopedVault, type ToolScope } from './scope';
import { plural } from './types';

/** Whether the caller may know of `path`, a note or a folder, and of what a folder holds. */
export function isOpenPlace(scope: ToolScope, vaultId: string, path: string): boolean {
  if (path === '') {
    return scope.mayReadVault(vaultId);
  }
  return [path, `${path}/any.md`].every((at) => !scope.isProtected(at, vaultId) && !scope.isDenied(at, vaultId) && !scope.isClosedRecord(at, vaultId) && scope.isReleased(vaultId, at));
}

/** How many of the unread `places` a call that looks in `folder` misses and may be told of. */
export function openGaps(scope: ToolScope, vaultId: string, places: readonly string[], folder: string): number {
  return places.filter((place) => (isUnder(place, folder) || isUnder(folder, place)) && isOpenPlace(scope, vaultId, place)).length;
}

/** The vaults left out because their folder is not there. */
export function goneNotes(scope: ToolScope): string[] {
  return scope.gone.map(({ name }) => `[vault "${name}" is not there at the moment (its folder is missing or its drive is not connected): its notes are missing from this answer]`);
}

/** The gaps one word search meets. */
export class SearchGaps {
  private readonly unreadVaults: string[] = [];
  private readonly unread = new Map<string, number>();
  private cut = 0;
  private skipped = 0;

  constructor(private readonly maxChars: number) {}

  vaultUnread(vault: ScopedVault): void {
    this.unreadVaults.push(vault.name);
  }

  placesUnread(vault: ScopedVault, count: number): void {
    if (count > 0) {
      this.unread.set(vault.name, (this.unread.get(vault.name) ?? 0) + count);
    }
  }

  noteCut(): void {
    this.cut += 1;
  }

  notSearched(count: number): void {
    this.skipped += count;
  }

  /** Whether something could not be read, so that finding nothing proves little. */
  get unreadable(): boolean {
    return this.unreadVaults.length > 0 || this.unread.size > 0;
  }

  lines(): string[] {
    return [
      ...(this.skipped > 0 ? [`[${plural(this.skipped, 'file')} not searched — narrow with \`path\`]`] : []),
      ...(this.cut > 0 ? [`[${plural(this.cut, 'very long note')} searched only up to character ${this.maxChars.toLocaleString('en-US')}]`] : []),
      ...this.unreadVaults.map((name) => `[vault "${name}" could not be read: its notes are missing from this answer]`),
      ...[...this.unread].map(([name, count]) => unreadNote(name, count)),
    ];
  }
}
