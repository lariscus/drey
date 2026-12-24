/**
 * Writing one call's change into a sidecar (req-830; ADR-0124): **a call is a change** —
 * its places are one MRSF comment whose `text` is the call's `why`, anchored at its first place, the rest in
 * `x_drey_places`. Which open changes the call meets is decided in `change-meet.ts` (D-286: a met change is never
 * rewritten); open changes are placed by the shared fit rule (`place-fit.ts`). Pure: the note's text in, sidecar
 * edits out.
 */
import { sameAuthor } from './companion-author';
import { MrsfComment, MrsfPlace, isSuggestion, placesOf, type ChangePlace } from './mrsf-types';
import { MrsfSidecar } from './mrsf-sidecar';
import { actsOn, contextOf, heldFor, locatePlaces, recordedNear, type HeldSpan, type Span } from './place-fit';
import { reanchor } from './reanchor';
import { atPlace, meetChanges, overlaps, spansOf, type Met, type Place, type Standing } from './change-meet';
import type { ProposedChange } from './suggestions';
import { lineStarts, spanOf } from './text-positions';
import { mrsfTimestamp, newCommentId } from './sidecar-path';
import { carriedReason } from './carried-reason';

export type { Place } from './change-meet';

const samePlace = (a: Place, b: Place): boolean =>
  a.from === b.from && a.to === b.to && a.proposed === b.proposed && a.insertAfter === b.insertAfter;

/**
 * D-279: where the editor holds each open change's places in the text a call reads (its tab's buffer), by change id,
 * each position with the key of the place it was found for (`of`, {@link heldFor}). The fit rule takes a held
 * position only where the place's words stand.
 */
export type EditorPlaces = ReadonlyMap<string, readonly HeldSpan[]>;

const spanAt = (held: HeldSpan | undefined): Span | undefined =>
  held?.from === undefined || held.to === undefined ? undefined : { from: held.from, to: held.to };

/**
 * D-285: where each place of a change that cannot be placed was last: where the editor held it, else its recorded
 * range while that still reads its words or context ({@link recordedNear}); else nothing says.
 */
function nearOf(places: readonly ChangePlace[], base: string, held: readonly (HeldSpan | undefined)[] | undefined): (Span | undefined)[] {
  const starts = lineStarts(base);
  return places.map((place, i) => spanAt(held?.[i]) ?? recordedNear(place, base, starts));
}

/**
 * The open suggestions of `sidecar`, in file order, each placed in `base` by the fit rule, from where `editor` holds
 * it when the caller knows (D-279); one that cannot be placed carries where it was last (D-285).
 */
function openChanges(sidecar: MrsfSidecar, base: string, editor?: EditorPlaces): Standing[] {
  return sidecar
    .comments()
    .filter((comment) => isSuggestion(comment) && !comment.resolved)
    .map((comment) => {
      const places = placesOf(comment);
      const held = heldFor(places, editor?.get(comment.id));
      const at = locatePlaces(places, base, held);
      return at === null ? { comment, places, at, near: nearOf(places, base, held) } : { comment, places, at };
    });
}

type AnchorFields = Pick<MrsfPlace, 'selected_text' | 'line' | 'end_line' | 'start_column' | 'end_column' | 'x_drey_before' | 'x_drey_after'>;

/** The MRSF anchor fields of a place in `base`, with the context that finds it again (`place-fit.ts`). */
function anchorOf(base: string, place: Place): AnchorFields {
  const context = contextOf(base, place.from, place.to);
  return { ...spanOf(base, place.from, place.to), selected_text: base.slice(place.from, place.to), x_drey_before: context.before, x_drey_after: context.after };
}

/** A place as an entry of `x_drey_places`. */
const furtherOf = (base: string, place: Place): MrsfPlace => ({
  ...anchorOf(base, place),
  x_drey_proposed: place.proposed,
  ...(place.insertAfter ? { x_drey_insert: 'after' as const } : {}),
});

/** A change's places as recorded: the comment's own anchor first, then `x_drey_places`. */
function recordsOf(comment: MrsfComment): MrsfPlace[] {
  const { selected_text, anchored_text, line, end_line, start_column, end_column, x_drey_insert, x_drey_before, x_drey_after } = comment;
  const fields = { selected_text, anchored_text, line, end_line, start_column, end_column, x_drey_insert, x_drey_before, x_drey_after };
  const first = Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));
  return [{ ...first, x_drey_proposed: comment.x_drey_proposed ?? '' }, ...(comment.x_drey_places ?? [])];
}

/**
 * Keeps the places `keep` (indices, in order) of the suggestion `comment` (req-830, R4: what an ask's change keeps),
 * **as they are recorded**: the first is the comment itself, every one after it an entry of `x_drey_places`. A kept
 * place is never recorded anew (D-281): its words, line fields and context stay, so the editor's carried position
 * still belongs to it after the reload. The id, the author, the thread, the reason and the timestamp stay.
 */
function keepPlaces(sidecar: MrsfSidecar, comment: MrsfComment, keep: readonly number[]): void {
  const records = recordsOf(comment);
  const [first, ...rest] = keep.map((i) => records[i]!);
  if (first === undefined) {
    sidecar.remove(comment.id);
    return;
  }
  sidecar.update(comment.id, {
    selected_text: first.selected_text ?? null,
    anchored_text: first.anchored_text ?? null,
    line: first.line ?? null,
    end_line: first.end_line ?? null,
    start_column: first.start_column ?? null,
    end_column: first.end_column ?? null,
    x_drey_proposed: first.x_drey_proposed,
    x_drey_insert: first.x_drey_insert ?? null,
    x_drey_before: first.x_drey_before ?? null,
    x_drey_after: first.x_drey_after ?? null,
    x_drey_places: rest.length > 0 ? rest : null,
  });
}

/**
 * The open changes not by `author` that `changes` would act on — the ones a reviewer must not propose against
 * (req-829). The caller refuses the change instead of {@link writeChange}.
 */
export function suggestionsInTheWay(
  sidecar: MrsfSidecar,
  base: string,
  changes: readonly ProposedChange[],
  options: { readonly author: string; readonly editor?: EditorPlaces },
): MrsfComment[] {
  const mine = changes.map((change) => actsOn(change));
  return openChanges(sidecar, base, options.editor)
    .filter((standing) => standing.at !== null && !sameAuthor(standing.comment.author, options.author))
    .filter((standing) => mine.some((span) => spansOf(standing).some((theirs) => overlaps(span, theirs))))
    .map((standing) => standing.comment);
}

/**
 * The open suggestions Drey's store did not write — no `x_drey_proposed` (another tool's, or one written by hand) —
 * that `changes` would act on, where MRSF's re-anchoring puts them. A model call never touches them: it is refused
 * for that text (D-280; fails closed, needs no name).
 */
function foreignInTheWay(sidecar: MrsfSidecar, base: string, changes: readonly ProposedChange[]): MrsfComment[] {
  const mine = changes.map((change) => actsOn(change));
  return sidecar
    .comments()
    .filter((comment) => comment.type === 'suggestion' && !comment.resolved && !isSuggestion(comment) && comment.reply_to === undefined)
    .filter((comment) => {
      const at = reanchor(base, comment);
      return at.from !== undefined && at.to !== undefined && mine.some((span) => overlaps(span, [at.from!, at.to!]));
    });
}


/** An open change of the call's author that the call superseded whole (D-286): settled as `superseded`, its thread kept. */
export interface Superseded {
  readonly id: string;
  /** How many places it had. */
  readonly places: number;
  /** How many of them the call did not touch: no longer proposed, since the change went whole. */
  readonly untouched: number;
}

/** What writing a call's places did (req-830). */
export interface ChangeWrite {
  /** The call's new change; `null` when the call made none (nothing new, or refused). */
  readonly id: string | null;
  /** How many places that change has. */
  readonly places: number;
  /** The open changes of the call's author it met, superseded whole, in file order. */
  readonly superseded: readonly Superseded[];
  /** Places of this ask's own changes that the ask's text no longer holds (R4). */
  readonly takenBack: number;
  /** The changes the write removed from the sidecar (R4: an ask's change the ask took back whole). */
  readonly gone: readonly string[];
  /** Open suggestions Drey's store did not write that the call would have acted on: then nothing was written. */
  readonly refusedBy: readonly MrsfComment[];
  /** Changes of this ask that lost a place to R4 and keep their other places. */
  readonly shrunk: readonly string[];
  /** Open changes of another author that the call would have acted on (D-286): then nothing was written. */
  readonly heldBy: readonly Held[];
  /**
   * The earlier changes of the call's author the new change replaced on the same passage (superseded, or an ask's
   * change taken back whole) whose reason it carries (req-975): their reason stands in its text.
   */
  readonly reasonsKept: readonly string[];
}

/** An open change of another author a call met (D-286), with the passage of the first place of it the call met. */
export interface Held {
  readonly comment: MrsfComment;
  /** That place's text as it stands in the note. */
  readonly passage: string;
}

/** A call that wrote nothing. */
const NOTHING: ChangeWrite = { id: null, places: 0, superseded: [], takenBack: 0, gone: [], shrunk: [], refusedBy: [], heldBy: [], reasonsKept: [] };

/** R4: the ask's own placed changes (`asked`): a place of theirs that is not among `places` is gone. */
function takeBack(sidecar: MrsfSidecar, asked: readonly Standing[], places: readonly Place[]): { takenBack: number; gone: string[]; shrunk: string[] } {
  let takenBack = 0;
  const gone: string[] = [];
  const shrunk: string[] = [];
  for (const standing of asked) {
    const stay = standing.places.flatMap((_, i) => (places.some((call) => samePlace(call, atPlace(standing, i)!)) ? [i] : []));
    if (stay.length < standing.places.length) {
      takenBack += standing.places.length - stay.length;
      (stay.length === 0 ? gone : shrunk).push(standing.comment.id);
      keepPlaces(sidecar, standing.comment, stay);
    }
  }
  return { takenBack, gone, shrunk };
}

/** Each met change of another author, with the passage of the first of its places the call met. */
function heldOf(others: readonly Met[], base: string): Held[] {
  return others.map(({ standing, touched }) => {
    const at = atPlace(standing, Math.min(...touched))!;
    return { comment: standing.comment, passage: base.slice(at.from, at.to) };
  });
}

/** Settles each met change of the call's author as superseded, whole (D-286). */
function supersede(sidecar: MrsfSidecar, mine: readonly Met[]): Superseded[] {
  return mine.map(({ standing, touched }) => {
    sidecar.update(standing.comment.id, { resolved: true, x_drey_outcome: 'superseded' });
    return { id: standing.comment.id, places: standing.places.length, untouched: standing.places.length - touched.size };
  });
}

/** The call's places as a new change with its reason. */
function addOwn(sidecar: MrsfSidecar, base: string, own: readonly Place[], options: { readonly author: string; readonly why: string }): string {
  const [first, ...rest] = own;
  const id = newCommentId();
  sidecar.add({
    id,
    author: options.author,
    timestamp: mrsfTimestamp(),
    text: options.why,
    type: 'suggestion',
    resolved: false,
    ...anchorOf(base, first!),
    x_drey_proposed: first!.proposed,
    ...(first!.insertAfter ? { x_drey_insert: 'after' as const } : {}),
    ...(rest.length > 0 ? { x_drey_places: rest.map((place) => furtherOf(base, place)) } : {}),
  });
  return id;
}

/**
 * Writes one call into `sidecar`. A change is always one call's text and one call's reason (D-286).
 *
 * - **Foreign** — a call that would act on an open suggestion Drey's store did not write (no `x_drey_proposed`) is
 *   refused whole: nothing is written, `refusedBy` names them.
 * - **Another author** — a call that would act on an open change of another author (a reviewer's, the owner's) is
 *   refused whole too: nothing is written, `heldBy` names them; the model asks the owner first.
 * - **Same author** — an open change of hers the call acts on is superseded whole: settled with the outcome
 *   `superseded`, its thread kept, and its places the call did not touch are no longer proposed (`untouched`).
 * - **R4** — `ask` names the changes this ask wrote before: a place of theirs that is not among `places` (the
 *   ask's whole proposed text, diffed anew) is gone — the model took it back — and a change without a place goes.
 *   A place that stands as the ask wrote it is not this call's; the ask's own changes are never met.
 * - Every other place of the call is its new change, with its `why`. Where it replaces earlier changes of hers on
 *   the same passage (superseded, or an ask's change taken back whole), their reasons come first, oldest first
 *   (`carried-reason.ts`; req-975). A change that keeps other places keeps its own reason.
 * - **Where they stand**: `editor`: where the open tab holds each open change (D-279), so an unsaved edit beside a
 *   place does not hide it from the call. A change of hers that cannot be placed is met where it was last (D-285).
 */
export function writeChange(
  sidecar: MrsfSidecar,
  base: string,
  places: readonly ProposedChange[],
  options: { readonly author: string; readonly why: string; readonly ask?: ReadonlySet<string>; readonly editor?: EditorPlaces },
): ChangeWrite {
  const refusedBy = foreignInTheWay(sidecar, base, places);
  if (refusedBy.length > 0) {
    return { ...NOTHING, refusedBy };
  }
  const ask = options.ask ?? new Set<string>();
  const open = openChanges(sidecar, base, options.editor);
  const asked = open.filter((standing) => ask.has(standing.comment.id) && standing.at !== null);
  const fresh = places.filter((place) => !asked.some((standing) => standing.places.some((_, i) => samePlace(atPlace(standing, i)!, place))));
  const meeting = meetChanges(
    open.filter((standing) => !ask.has(standing.comment.id)),
    fresh,
    options.author,
  );
  if (meeting.others.length > 0) {
    return { ...NOTHING, heldBy: heldOf(meeting.others, base) };
  }
  const replacing = meetChanges(asked, fresh, options.author).mine;
  const { takenBack, gone, shrunk } = takeBack(sidecar, asked, places);
  const superseded = supersede(sidecar, meeting.mine);
  // The replaced changes in the sidecar's order (`open`), which decides between equal times.
  const replaced = [...replacing.filter((met) => gone.includes(met.standing.comment.id)), ...meeting.mine].map((met) => met.standing);
  const reason = carriedReason(open.filter((standing) => replaced.includes(standing)).map((standing) => standing.comment), options.why);
  const id = fresh.length > 0 ? addOwn(sidecar, base, fresh, { author: options.author, why: reason.text }) : null;
  const reasonsKept = id === null ? [] : reason.kept;
  return { id, places: fresh.length, superseded, takenBack, gone, shrunk, refusedBy: [], heldBy: [], reasonsKept };
}
