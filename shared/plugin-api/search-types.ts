/**
 * The section-search shapes the plugin SDK speaks (ADR-0044): the
 * vocabulary (`TagEntry`) and the tag+free-text query/hit pair. Owned here
 * — not imported from the tags plugin — so the contract stays independent
 * of whichever plugin registers the provider.
 */

/** One tag in the vault-wide vocabulary, with its section count. */
export interface TagEntry {
  tag: string;
  count: number;
  /**
   * Resolved display color (`#rrggbb`) when the provider serves prefix
   * styles — informational; base surfaces resolve styles themselves via
   * `shared/tag-style.ts` so unconfigured tags still get their auto color.
   */
  color?: string;
}

/** One configured tag-prefix style (lower-case prefix, `#rrggbb` color). */
export interface TagPrefixStyle {
  /** Lower-case, no leading `#`, no trailing `/` — `proj/frontend`. */
  prefix: string;
  color: string;
  /** SDK 1.98 (req-595): the owner's optional one-line description of the prefix. */
  description?: string;
}

/**
 * SDK 1.98 (req-595): the three built-in tag roles. A role is a
 * reading of a free inline tag by its configured one-segment prefix —
 * nothing is written into notes, the tag grammar is unchanged.
 */
export type TagRoleId = 'meeting' | 'person' | 'topic';

/** SDK 1.98: one configured role — always all three, each with its own prefix. */
export interface TagRoleStyle {
  role: TagRoleId;
  /** One lower-case tag segment, never `task`, unique across roles and free prefixes. */
  prefix: string;
  color: string;
  description?: string;
}

/**
 * SDK 1.98: what a tag means under the configured roles
 * (`shared/tag-roles.ts` → `resolveTagRole`). Values are the tag's own
 * lower-case segments; a `null` value is the bare role tag (`#m`, `#p`).
 * A person is `#p`, `#p/{name}` (internal) or `#p/{company}/{name}`; a
 * deeper `#p/…` tag is no person and resolves to no role at all.
 */
export type TagRoleMatch =
  | { readonly role: 'meeting'; readonly meeting: string | null }
  | {
      readonly role: 'person';
      readonly name: string | null;
      readonly company: string | null;
      readonly internal: boolean;
    }
  | { readonly role: 'topic'; readonly topic: string | null };

/**
 * Free-text matching flags for a {@link TagSearchQuery}. Absent fields mean
 * the historical defaults: case-insensitive substring terms.
 */
export interface TextMatchOptions {
  /** Default false (case-insensitive). */
  caseSensitive?: boolean;
  /** Match whole words only (Unicode letter/digit boundaries). Default false. */
  wholeWord?: boolean;
  /** `text` is ONE regular expression instead of whitespace-split terms. Default false. */
  regex?: boolean;
  /**
   * SDK 1.294: the words are also found in other forms (`Rechnungen`, `Rechnung`), after the hits that hold them as typed.
   * Not with `caseSensitive`, `wholeWord` or `regex`, nor for words in quotation marks. Default false.
   */
  forms?: boolean;
}

/** Tags (AND) plus free-text terms (AND) over heading-delimited sections. */
export interface TagSearchQuery {
  tags: readonly string[];
  text: string;
  /** Matcher flags; omitted = case-insensitive substring terms. */
  match?: TextMatchOptions;
}

/**
 * A marked range of a hit (SDK 1.226), end excluded. Without a `kind` it is what the text of the query matches, and what a
 * replace changes. `tag`: a tag of the query. `name`: in the file's name. `lines`: a pattern's match over a line's end.
 * `form` (SDK 1.294): another form of a word of the query.
 */
export interface HitMark {
  readonly from: number;
  readonly to: number;
  readonly kind?: 'tag' | 'name' | 'lines' | 'form';
}

/** One matching section: where a click should land, plus a snippet. */
export interface TagSearchHit {
  path: string;
  heading: string;
  /** 1-based line the section starts on. */
  line: number;
  /** SDK 1.226: the 1-based line of the first match; the section's line where the heading or the file's name matches. */
  matchLine?: number;
  /** ~240-char window around the first match, whitespace collapsed. */
  snippet: string;
  /** SDK 1.226: the matches in `snippet`, in order. */
  marks?: readonly HitMark[];
  /** SDK 1.226: the matches in `heading`. */
  headingMarks?: readonly HitMark[];
  /** The full section body (heading excluded). */
  text: string;
  /** SDK 1.294: a word of the query stands here only in another form. */
  form?: true;
  /** Set by the caller when the hit came from an unsaved buffer. */
  unsaved?: boolean;
  /**
   * The hit's vault id (ADR-0051). Present on vault-backed hits (so a
   * cross-vault search can open the right file); may be absent on
   * unsaved-buffer hits from older callers that don't know it.
   */
  vaultId?: string;
}

/**
 * SDK 1.132 (D-163): one hit of a paged section search — a {@link TagSearchHit}
 * whose full text rides only when the page asked for it (`withText`).
 */
export type SectionHit = Omit<TagSearchHit, 'text'> & { text?: string };

/**
 * SDK 1.132 (D-163): which page of a section search to answer, and what to
 * leave out before counting. Hits are ordered by path, vault id, line; those with `form` come last.
 */
export interface SectionSearchPageRequest {
  /** Hits to skip; default 0. */
  offset?: number;
  /** Hits to answer; default 100, at most 500. */
  limit?: number;
  /** Include each hit's full section text (an export); default false. */
  withText?: boolean;
  /** Leave out hits in each vault's chats folder. */
  excludeChats?: boolean;
  /** Leave out these files (open tabs whose unsaved text the caller searches itself). */
  exclude?: readonly { vaultId: string; path: string }[];
}

/** SDK 1.132 (D-163): one page of hits, with the size of the whole result. */
export interface SectionSearchPage {
  hits: readonly SectionHit[];
  /** Hits in the whole result, after the request's filters. */
  total: number;
  /** Distinct files in the whole result. */
  files: number;
}
