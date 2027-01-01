/**
 * The pure halves of the Settings screen's section tree and search (E13-22):
 * what a page declares, how a query filters the declared entries, and which
 * section the scroll position is in. No DOM, no Angular -- the screen and
 * the specs share these.
 */

import { foldText } from '../../../shared/section-search';

/** One expandable entry under a category: a part of that page. */
export interface SettingsSection {
  /** Matches the page's `data-settings-section` anchor element. */
  readonly id: string;
  readonly label: string;
}

/** One searchable setting (or the page itself, when `key` is empty). */
export interface SettingsSearchEntry {
  /** Stable key of the setting; also matched by the search unless `keyUnsearched`. */
  readonly key: string;
  readonly label: string;
  readonly description?: string;
  /** The section of the page the setting sits in. */
  readonly section?: string;
  /** The key only leads to the row: an id or a path, in which the search would find what the hit does not show. */
  readonly keyUnsearched?: true;
}

/** A search hit: the entry plus where it lives. */
export interface SettingsSearchHit {
  readonly categoryId: string;
  readonly categoryLabel: string;
  readonly sectionLabel: string | null;
  readonly entry: SettingsSearchEntry;
}

export interface SettingsSearchSource {
  readonly id: string;
  readonly label: string;
  readonly hint: string;
  readonly words?: string;
  readonly description?: string;
  readonly sections?: readonly SettingsSection[];
  readonly entries?: readonly SettingsSearchEntry[];
}

/**
 * Filters the settings of every page: all words of the query must occur in
 * the entry's label, description or key (as Search compares text: case and accents aside). A page itself
 * is searchable by its label, hint, description and extra words. Order: the pages' own
 * order, a page's own entry first.
 */
export function searchSettings(
  sources: readonly SettingsSearchSource[],
  query: string,
): SettingsSearchHit[] {
  const wanted = foldText(query).split(/\s+/).filter((word) => word !== '');
  if (wanted.length === 0) {
    return [];
  }
  const hits: SettingsSearchHit[] = [];
  for (const source of sources) {
    const own: SettingsSearchEntry = {
      key: '',
      label: source.label,
      description: [source.description, source.hint].filter(Boolean).join(' '),
    };
    const entries = [own, ...(source.entries ?? [])];
    for (const entry of entries) {
      const words = entry === own ? (source.words ?? '') : '';
      const haystack = foldText(`${entry.label} ${entry.description ?? ''} ${entry.keyUnsearched === true ? '' : entry.key} ${words}`);
      if (wanted.every((word) => haystack.includes(word))) {
        hits.push({
          categoryId: source.id,
          categoryLabel: source.label,
          sectionLabel: source.sections?.find((s) => s.id === entry.section)?.label ?? null,
          entry,
        });
      }
    }
  }
  return hits;
}

/**
 * The section the page is scrolled to: the last anchor whose top has
 * reached the scrollport's top (plus `offset`). Before the first anchor the
 * first one counts. `anchors` are in page order.
 */
export function activeSection(
  anchors: readonly { readonly id: string; readonly top: number }[],
  scrollTop: number,
  offset: number,
): string | null {
  let current: string | null = anchors[0]?.id ?? null;
  for (const anchor of anchors) {
    if (anchor.top <= scrollTop + offset) {
      current = anchor.id;
    }
  }
  return current;
}
