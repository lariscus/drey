import { Injectable, signal } from '@angular/core';
import type { TagEntry, TagPrefixStyle, TagRoleStyle } from '../../../shared/plugin-api/search-types';
import { resolveTagStyle, type TagStyleInfo } from '../../../shared/tag-style';
import type { TagFieldVocabulary } from './tag-field';

/**
 * The base's window onto the tag vocabulary (milestone 33): entries and
 * prefix styles come from the section-search provider — the Tags plugin —
 * over `search:vocabulary`, refreshed on every `search:changed` push.
 *
 * Base owns the *rendering* of tags (pills, chips, completion); the plugin
 * stays the data owner (ADR-0044). With no provider registered (tags
 * plugin disabled or failed) everything degrades: empty completion, no
 * configured prefixes — tags still render with auto palette colors.
 */
@Injectable({ providedIn: 'root' })
export class TagVocabularyService implements TagFieldVocabulary {
  /** The vault-wide tag vocabulary with section counts. */
  readonly entries = signal<readonly TagEntry[]>([]);
  /** Configured prefix styles from the provider (empty when unimplemented). */
  readonly prefixes = signal<readonly TagPrefixStyle[]>([]);
  /** The three tag roles from the provider (req-595; empty when unimplemented). */
  readonly roles = signal<readonly TagRoleStyle[]>([]);
  /** Bumps on every successful pull — the pill decorations re-resolve on it. */
  readonly stylesRevision = signal(0);

  constructor() {
    void this.refresh();
    // Optional-chained: a partial `dreyApi` stub (tests) may lack the channel.
    window.dreyApi?.onSearchChanged?.(() => void this.refresh());
  }

  /** Resolves one tag's color: its role or longest configured prefix, else auto palette. */
  styleFor(tag: string): TagStyleInfo {
    return resolveTagStyle(tag, this.prefixes(), this.roles());
  }

  private async refresh(): Promise<void> {
    try {
      const payload = await window.dreyApi.searchVocabulary();
      this.entries.set(payload.entries);
      this.prefixes.set(payload.prefixes);
      this.roles.set(payload.roles ?? []);
      this.stylesRevision.update((n) => n + 1);
    } catch {
      // No provider / IPC failure: degrade to empty, keep last good data.
    }
  }
}
