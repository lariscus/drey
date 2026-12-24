import { Injectable } from '@angular/core';
import type { ReviewProfile, ReviewProfileSource } from '../../../shared/plugin-api/renderer';

interface Entry<T> {
  readonly owner: string;
  readonly value: T;
}

/**
 * Where a document's *Review* gets its profiles from: the Assistant offers its own, a plugin that knows more adds
 * to them, and the Assistant never imports that plugin. The base attaches no meaning beyond the order: profiles in
 * registration order, a repeated id dropped.
 */
@Injectable({ providedIn: 'root' })
export class ReviewRegistry {
  private sources: readonly Entry<ReviewProfileSource>[] = [];

  registerProfiles(owner: string, source: ReviewProfileSource): () => void {
    const entry: Entry<ReviewProfileSource> = { owner, value: source };
    this.sources = [...this.sources, entry];
    return () => {
      this.sources = this.sources.filter((e) => e !== entry);
    };
  }

  /** Every source's profiles now; a source that throws or answers nonsense is left out. */
  async profiles(): Promise<readonly ReviewProfile[]> {
    const lists = await Promise.all(this.sources.map((entry) => Promise.resolve().then(() => entry.value()).catch(() => [])));
    const seen = new Set<string>();
    const out: ReviewProfile[] = [];
    for (const profile of lists.flat()) {
      if (!isProfile(profile) || seen.has(profile.id)) {
        continue;
      }
      seen.add(profile.id);
      out.push({ id: profile.id, label: profile.label.trim(), instructions: profile.instructions });
    }
    return out;
  }
}

function isProfile(value: unknown): value is ReviewProfile {
  const p = value as Partial<ReviewProfile> | null;
  return (
    p !== null &&
    typeof p === 'object' &&
    typeof p.id === 'string' &&
    p.id.trim() !== '' &&
    typeof p.label === 'string' &&
    p.label.trim() !== '' &&
    typeof p.instructions === 'string'
  );
}
