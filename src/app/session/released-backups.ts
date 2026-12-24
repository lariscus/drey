const KEY = 'drey.session.released';

/**
 * The backups whose text was given back to the owner and then saved or discarded: the only ones a start may delete.
 * Kept in `localStorage`, one list for every workspace's session, so a deletion the last run did not finish is finished.
 */
export class ReleasedBackups {
  ids(): string[] {
    try {
      const stored: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
      return Array.isArray(stored) ? stored.filter((id): id is string => typeof id === 'string') : [];
    } catch {
      return [];
    }
  }

  add(ids: readonly string[]): void {
    this.store([...new Set([...this.ids(), ...ids])]);
  }

  /** Forgets ids: deleted now, or in use again. */
  drop(ids: readonly string[]): void {
    this.store(this.ids().filter((id) => !ids.includes(id)));
  }

  private store(ids: readonly string[]): void {
    try {
      localStorage.setItem(KEY, JSON.stringify(ids));
    } catch {
      // Storage full or unavailable: the backup files stay, no text is lost.
    }
  }
}
