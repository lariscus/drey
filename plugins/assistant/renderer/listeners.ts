/** Listeners of one kind, as the target's `on…` members hand them out. */
export class Listeners<T extends unknown[]> {
  private readonly all = new Set<(...args: T) => void>();
  add(listener: (...args: T) => void): () => void {
    this.all.add(listener);
    return () => this.all.delete(listener);
  }
  fire(...args: T): void {
    for (const listener of [...this.all]) {
      listener(...args);
    }
  }
}
