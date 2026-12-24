/**
 * What the owner has to be told, each once in a run. Whoever meets it adds it, whenever that is; `main.ts` listens as
 * soon as there is a window to tell him in and gets what came before too.
 */
export class ToldOnce<T> {
  private readonly told = new Set<string>();
  private readonly waiting: T[] = [];
  private listener: ((items: readonly T[]) => void) | null = null;

  constructor(private readonly keyOf: (item: T) => string) {}

  add(item: T): void {
    const key = this.keyOf(item);
    if (this.told.has(key)) {
      return;
    }
    this.told.add(key);
    if (this.listener === null) {
      this.waiting.push(item);
    } else {
      this.listener([item]);
    }
  }

  listen(listener: (items: readonly T[]) => void): void {
    this.listener = listener;
    if (this.waiting.length > 0) {
      listener(this.waiting.splice(0));
    }
  }
}
