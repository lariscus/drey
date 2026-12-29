/** A choice of a conversation that is not registered yet (a ticket opening in the editor): taken when it appears, for a moment only. */
const WANTED_MS = 5_000;

export class WantedTarget {
  private wanted: { readonly id: string; readonly until: number } | null = null;

  wait(id: string): void {
    this.wanted = { id, until: Date.now() + WANTED_MS };
  }

  forget(): void {
    this.wanted = null;
  }

  /** The choice once its target is there, or null; one waited for too long is forgotten. */
  take(isThere: (id: string) => boolean): string | null {
    if (this.wanted !== null && Date.now() > this.wanted.until) {
      this.wanted = null;
    }
    return this.wanted !== null && isThere(this.wanted.id) ? this.wanted.id : null;
  }
}
