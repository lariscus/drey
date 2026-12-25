import { Injectable, inject } from '@angular/core';
import { WorkspaceService } from '../workspace';

const DRAFTS_KEY = 'drey.topic-drafts';

/**
 * The words that stand in the fields of the topic pages and are in no note yet, one text per topic. They are kept with
 * every letter, so a closed tab, a closed Drey or a crash loses none: they stand in the field again when the page is
 * opened, as on the quick note. Nobody is asked at closing.
 */
@Injectable({ providedIn: 'root' })
export class TopicDrafts {
  private readonly workspaces = inject(WorkspaceService);

  get(topic: string): string {
    const all = this.all();
    return Object.hasOwn(all, topic) ? (all[topic] ?? '') : '';
  }

  /** False when the text could not be kept. */
  set(topic: string, text: string): boolean {
    const { [topic]: _old, ...others } = this.all();
    try {
      localStorage.setItem(this.workspaces.storageKey(DRAFTS_KEY), JSON.stringify(text === '' ? others : { ...others, [topic]: text }));
      return true;
    } catch {
      return false;
    }
  }

  private all(): Readonly<Record<string, string>> {
    try {
      const stored: unknown = JSON.parse(localStorage.getItem(this.workspaces.storageKey(DRAFTS_KEY)) ?? '{}');
      return typeof stored === 'object' && stored !== null ? (stored as Record<string, string>) : {};
    } catch {
      return {};
    }
  }
}
