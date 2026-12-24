import { signal } from '@angular/core';
import { docKey } from '../services/open-doc';

/**
 * What a plugin set for documents (SDK 1.69: section states, meta-bar
 * items): per owner plugin, per document, one value. The owner's value for a
 * document is replaced as a whole; a document's values go when it closes
 * (`retainOnly`) and an owner's when it is deactivated (`clear`). Owners keep
 * the order of their first `set`, which is the order `entriesFor` answers in.
 * The base attaches no meaning to the values.
 */
export class PerDocPluginStore<T> {
  private readonly sources = signal<ReadonlyMap<string, ReadonlyMap<string, T>>>(new Map());
  private readonly listeners = new Set<() => void>();

  /** Reading it inside a computed or effect makes that follow every change. */
  readonly revision = this.sources.asReadonly();

  /** Replaces one owner's value for one document; `null` removes it. */
  set(owner: string, vaultId: string, path: string, value: T | null): void {
    const key = docKey(vaultId, path);
    const byDoc = new Map(this.sources().get(owner) ?? []);
    if (value === null) {
      byDoc.delete(key);
    } else {
      byDoc.set(key, value);
    }
    const next = new Map(this.sources());
    next.set(owner, byDoc);
    if (byDoc.size === 0 && value === null) {
      next.delete(owner);
    }
    this.publish(next);
  }

  /** Drops everything one owner set. */
  clear(owner: string): void {
    if (this.sources().has(owner)) {
      const next = new Map(this.sources());
      next.delete(owner);
      this.publish(next);
    }
  }

  /** Drops the values of every document whose tab key `isOpen` does not know. */
  retainOnly(isOpen: (key: string) => boolean): void {
    let changed = false;
    const next = new Map<string, ReadonlyMap<string, T>>();
    for (const [owner, byDoc] of this.sources()) {
      const kept = new Map([...byDoc].filter(([key]) => isOpen(key)));
      changed ||= kept.size !== byDoc.size;
      if (kept.size > 0) {
        next.set(owner, kept);
      }
    }
    if (changed || next.size !== this.sources().size) {
      this.publish(next);
    }
  }

  /** Every owner's value for one document, in the order the owners first set one. */
  entriesFor(vaultId: string, path: string): readonly { readonly owner: string; readonly value: T }[] {
    const key = docKey(vaultId, path);
    const out: { owner: string; value: T }[] = [];
    for (const [owner, byDoc] of this.sources()) {
      const value = byDoc.get(key);
      if (value !== undefined) {
        out.push({ owner, value });
      }
    }
    return out;
  }

  /** Calls `listener` after every change. Returns the unsubscribe. */
  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private publish(next: ReadonlyMap<string, ReadonlyMap<string, T>>): void {
    this.sources.set(next);
    for (const listener of [...this.listeners]) {
      listener();
    }
  }
}
