/**
 * IPC contract, tag part: the tag vocabulary over the section-search
 * provider (ADR-0017)
 * (`shared/ipc-api.ts` is the barrel).
 */

/**
 * One tag in the vault-wide vocabulary, for `#tag` autocomplete and the
 * search panel's tag picker. `count` is how many heading-sections carry
 * the tag (`electron/tags/TagIndex`).
 */
export interface TagEntry {
  tag: string;
  count: number;
}

/**
 * The vocabulary + prefix-style payload the section-search provider serves
 * (see `search:vocabulary`). Empty when no provider is registered (e.g. the
 * tags plugin is disabled) — consumers degrade to no completion / auto
 * colors.
 */
export interface TagVocabularyPayload {
  entries: TagEntry[];
  prefixes: Array<{ prefix: string; color: string; description?: string }>;
  /** The three tag roles (req-595); empty when no provider serves them. */
  roles: Array<{ role: 'meeting' | 'person' | 'topic'; prefix: string; color: string; description?: string }>;
}

/** Tag suggestions and the tag vocabulary. */
export interface TagsIpc {
  /**
   * The tag vocabulary + configured prefix styles from the section-search
   * provider (the tags plugin registers it). Resolves to empty arrays when
   * no provider is registered — features degrade, never throw.
   */
  searchVocabulary(): Promise<TagVocabularyPayload>;

  /**
   * Fires when the section-search provider or its index changed (index
   * rebuild, settings change, plugin enable/disable). Returns an
   * unsubscribe.
   */
  onSearchChanged(listener: () => void): () => void;
}
