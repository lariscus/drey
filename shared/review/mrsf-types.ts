/**
 * The MRSF 1.0 data shapes Drey reads and writes (ADR-0113, the Markdown
 * Review Sidecar Format, https://sidemark.org): one comment as the spec
 * defines it, plus Drey's own `x_drey_` extension fields for suggestions.
 * Every other field of a sidecar stays in the YAML document untouched —
 * the reader never needs to model it to round-trip it.
 */

/** The format version Drey writes; it reads every `1.x`. */
export const MRSF_VERSION = '1.0';

/** The major version Drey understands; another one is refused. */
export const MRSF_MAJOR = 1;

/** `text` longer than this is cut on write (MRSF §6.1: SHOULD NOT exceed). */
export const MRSF_TEXT_MAX = 16384;

/** `selected_text` longer than this is not stored (MRSF §6.2: MUST NOT exceed). */
export const MRSF_SELECTED_TEXT_MAX = 4096;

/** The name of Crew's companion, and what the assistant signed with until 2026-12; what it signs with now is `companionSignature`. */
export const COMPANION_AUTHOR = 'Pia';

/**
 * What Drey's suggestion field `x_drey_outcome` records once a suggestion is settled: the owner accepted or rejected
 * it, or a later call met it without rewriting it (`superseded`, D-280).
 */
export type SuggestionOutcome = 'accepted' | 'rejected' | 'superseded';

/**
 * One comment. The required fields of MRSF §6.1 are always present here (a
 * comment missing them in the file is read with defaults or skipped, see
 * `MrsfSidecar`); the optional ones only when the file carries them.
 */
export interface MrsfComment {
  readonly id: string;
  readonly author: string;
  /** RFC 3339 with an offset. */
  readonly timestamp: string;
  /** Plain text (ADR-0113: rendered plain, links clickable). */
  readonly text: string;
  readonly resolved: boolean;
  readonly type?: string;
  readonly severity?: string;
  readonly reply_to?: string;
  /** 1-based. */
  readonly line?: number;
  /** 1-based, inclusive. */
  readonly end_line?: number;
  /** 0-based UTF-16 offset in the line, inclusive. */
  readonly start_column?: number;
  /** 0-based UTF-16 offset in `end_line` (or `line`), exclusive. */
  readonly end_column?: number;
  /** The text the reviewer selected; authoritative for re-anchoring, never rewritten. */
  readonly selected_text?: string;
  /** The text now at the anchor, when it differs from `selected_text`. */
  readonly anchored_text?: string;
  readonly selected_text_hash?: string;
  readonly commit?: string;
  /** Drey: the suggested text; empty deletes the anchored passage (ADR-0113). */
  readonly x_drey_proposed?: string;
  /** Drey: `after` inserts `x_drey_proposed` after the anchor instead of replacing it. */
  readonly x_drey_insert?: 'after';
  /**
   * Drey (D-280): the text before and after a change's place on its own line, up to 32
   * characters each side — what finds the place again when its line moved (`place-fit.ts`).
   */
  readonly x_drey_before?: string;
  readonly x_drey_after?: string;
  /** Drey: how a suggestion was settled, written with `resolved: true`. */
  readonly x_drey_outcome?: SuggestionOutcome;
  /** Drey (req-654): a rejected suggestion that went to Pia with a hand-over, so it is not carried again. */
  readonly x_drey_handed?: boolean;
  /** Drey (req-654): a diagram change record — the file as it was before Pia's live write. */
  readonly x_drey_previous?: string;
  /** Drey (req-654): a diagram change record — the content hash of what Pia wrote (reject restores only while it matches). */
  readonly x_drey_written?: string;
  /** Drey: a change record of a drawing: how many parts its writes changed, all together. */
  readonly x_drey_changes?: number;
  /**
   * Drey (req-830): the places of a change after its first — one `vault_edit` call is one change, in as many
   * places as it takes. The first place is the comment itself (its anchor, `x_drey_proposed`, `x_drey_insert`),
   * so another MRSF tool shows a comment with a reason at the first passage; a change written before req-830
   * has no further places.
   */
  readonly x_drey_places?: readonly MrsfPlace[];
  /** Drey: the answers a question offers, each ready to take: a comment, no suggestion, so any other tool shows its text. */
  readonly x_drey_wordings?: readonly MrsfWording[];
}

/** Drey (req-830): a further place of a change in several places — the anchor fields of a comment, and the new text. */
export interface MrsfPlace {
  /** The passage the place replaces; authoritative for re-anchoring, never rewritten. */
  readonly selected_text?: string;
  /** The text now at the place, when it differs from `selected_text`. */
  readonly anchored_text?: string;
  /** 1-based. */
  readonly line?: number;
  /** 1-based, inclusive. */
  readonly end_line?: number;
  /** 0-based UTF-16 offset in the line, inclusive. */
  readonly start_column?: number;
  /** 0-based UTF-16 offset in `end_line` (or `line`), exclusive. */
  readonly end_column?: number;
  /** The new text; empty deletes the passage. */
  readonly x_drey_proposed: string;
  /** `after` inserts `x_drey_proposed` after the anchor instead of replacing it. */
  readonly x_drey_insert?: 'after';
  /** The text before and after the place on its line (D-280), as on the comment. */
  readonly x_drey_before?: string;
  readonly x_drey_after?: string;
}

/** Drey: one answer to a question: a place with its new text, and what the owner reads before it. */
export interface MrsfWording extends MrsfPlace {
  readonly label: string;
}

/** The fields a write may set; `null` removes a field from the comment. */
export type MrsfCommentPatch = {
  readonly [K in Exclude<keyof MrsfComment, 'id'>]?: MrsfComment[K] | null;
};

/** Why a sidecar could not be read. */
export type MrsfReadFailure =
  /** `mrsf_version` names a major version Drey does not know (MRSF §5: MUST reject). */
  | { readonly reason: 'version'; readonly version: string }
  /** Not YAML, or not an MRSF document (no `comments` list, no version). */
  | { readonly reason: 'invalid'; readonly detail: string };

/** Whether a comment is one of Drey's suggestions (ADR-0113). */
export function isSuggestion(comment: MrsfComment): boolean {
  return comment.type === 'suggestion' && comment.x_drey_proposed !== undefined;
}

/** One place of a change as the editor and the tools read it: the passage, where it is, and the new text. */
export interface ChangePlace {
  readonly selected_text?: string;
  readonly anchored_text?: string;
  readonly line?: number;
  readonly end_line?: number;
  readonly start_column?: number;
  readonly end_column?: number;
  /** The new text; empty deletes the passage. */
  readonly proposed: string;
  /** The new text goes after the passage, which stays. */
  readonly insertAfter: boolean;
  /** The text before and after the passage on its line when it was recorded; absent on places written earlier. */
  readonly before?: string;
  readonly after?: string;
}

/**
 * The places of a suggestion, in the order they were written: the comment itself first, then `x_drey_places`
 * (req-830). A suggestion that is not a change has none.
 */
export function placesOf(comment: MrsfComment): readonly ChangePlace[] {
  if (!isSuggestion(comment)) {
    return [];
  }
  const first: ChangePlace = {
    selected_text: comment.selected_text,
    anchored_text: comment.anchored_text,
    line: comment.line,
    end_line: comment.end_line,
    start_column: comment.start_column,
    end_column: comment.end_column,
    proposed: comment.x_drey_proposed ?? '',
    insertAfter: comment.x_drey_insert === 'after',
    ...contextFields(comment),
  };
  return [first, ...(comment.x_drey_places ?? []).map(asPlace)];
}

const asPlace = (place: MrsfPlace): ChangePlace => ({ ...place, proposed: place.x_drey_proposed, insertAfter: place.x_drey_insert === 'after', ...contextFields(place) });

/** The answers a question offers, in the order they were written. */
export const wordingsOf = (comment: MrsfComment): readonly { readonly label: string; readonly place: ChangePlace }[] =>
  (comment.x_drey_wordings ?? []).map((wording) => ({ label: wording.label, place: asPlace(wording) }));

/** A recorded context as a place carries it: both sides, or none. */
function contextFields(fields: { readonly x_drey_before?: string; readonly x_drey_after?: string }): { before?: string; after?: string } {
  return fields.x_drey_before === undefined || fields.x_drey_after === undefined ? {} : { before: fields.x_drey_before, after: fields.x_drey_after };
}
