import { buildThreads, isSuggestion, lineAt, lineStarts, placesOf, placesSaying, proposeTrackedChanges, reopenBlock, sectionAt, settlePlaces, writeChange } from '../../../shared/review';
import { applyOpsTo, MrsfSidecar, newCommentId, mrsfTimestamp, spanOf, type SuggestionOutcome, type MissedOp, type MrsfComment, type MrsfReadFailure, type SidecarOp } from '../../../shared/review';
import type { ChangePlace, ChangeWrite, EditorPlaces, HeldSpan, ReopenBlock } from '../../../shared/review';
import type { ReviewMark } from '@markdown-surface/review-marks';
import { confirmedPlaces, detachedAll, heldChanges, mapHeld, placeAll, placeEdits, refind, rekeyed, type PlaceEdit, type ThreadPlace } from './change-fit';
import { syncPatch } from './review-sync';
import { openMarks, pointed, rankOf, settledMarks, type PlacedThread } from './review-threads';

export type { PlaceEdit, ThreadPlace } from './change-fit';
export type { PlacedThread } from './review-threads';

/**
 * One note's comments while it is open (ADR-0113): the sidecar, and where each thread points in the tab's buffer.
 * Positions are found once — a comment by MRSF's re-anchoring, an open change by the fit rule (`change-fit.ts`) —
 * and then follow the editor's edits; the line fields follow on save. A sidecar Drey cannot read (another major
 * version, broken YAML) is shown as that failure and never written.
 */
export class ReviewDoc {
  /** Every thread's places, in their order; a change has one entry per place (req-830). */
  private places = new Map<string, ThreadPlace[]>();
  /**
   * Open changes that cannot be placed now, with where they were last held: looked for again when the text changes
   * ({@link recheck}) — an undo, a paste, a line restored — without writing anything.
   */
  private waiting = new Map<string, readonly ThreadPlace[]>();

  private constructor(
    readonly notePath: string,
    private sidecar: MrsfSidecar | null,
    private unreadable: MrsfReadFailure | null,
  ) {}

  /** What was changed here before the comments file became unreadable. */
  private unwritten: readonly SidecarOp[] = [];

  /** Why the comments file cannot be read; `null`: it can. */
  get failure(): MrsfReadFailure | null {
    return this.unreadable;
  }

  /**
   * `text` is the sidecar as read (`null`: none yet); `buffer` the note's text in the tab; `previous` the note's
   * comments as they were open until now — a change stays where the editor carried it, if it still stands there.
   */
  static read(notePath: string, text: string | null, buffer: string, previous?: ReviewDoc | null): ReviewDoc {
    if (text === null) {
      return new ReviewDoc(notePath, null, null);
    }
    const result = MrsfSidecar.parse(text);
    const doc = result.ok ? new ReviewDoc(notePath, result.sidecar, null) : new ReviewDoc(notePath, null, result);
    doc.reanchorAll(buffer, previous?.places, previous?.waiting);
    return doc;
  }

  /**
   * The comments file reads `text` now: this note's comments become those, with what was changed here since and is not
   * in the file yet put on top: `waiting` (taken from here already, on its way into the file; whoever writes it tells
   * what does not fit) and what was not taken yet, whose misfits are answered. `own`: the text is this window's own
   * write, so a comment stays where the editor carried it; else every thread is found again in `buffer`.
   */
  adopt(text: string | null, buffer: string, own: boolean, waiting: readonly SidecarOp[] = []): MissedOp[] {
    const pending = this.takeOps();
    const before = JSON.stringify(this.comments());
    const carried = this.places;
    const read = text === null ? null : MrsfSidecar.parse(text);
    this.unreadable = read?.ok === false ? read : null;
    this.sidecar = read?.ok === true ? read.sidecar : null;
    if (this.unreadable !== null) {
      this.unwritten = pending;
      this.reanchorAll(buffer);
      return [];
    }
    if (waiting.length > 0) {
      applyOpsTo(this.ensureSidecar(), waiting);
      this.sidecar?.takeOps();
    }
    const missed = pending.length === 0 ? [] : applyOpsTo(this.ensureSidecar(), pending);
    if (own && JSON.stringify(this.comments()) === before) {
      return missed;
    }
    this.reanchorAll(buffer);
    for (const { root } of own ? buildThreads(this.comments()) : []) {
      const at = carried.get(root.id);
      if (at !== undefined && pointed(at) && !(isSuggestion(root) && !root.resolved)) {
        this.places.set(root.id, at);
      }
    }
    return missed;
  }

  /** What was changed here since the last call: the caller sees to it that the comments file gets it. */
  takeOps(): readonly SidecarOp[] {
    const taken = [...this.unwritten, ...(this.sidecar?.takeOps() ?? [])];
    this.unwritten = [];
    return taken;
  }

  get writable(): boolean {
    return this.failure === null;
  }

  comments(): readonly MrsfComment[] {
    return this.sidecar?.comments() ?? [];
  }

  /** Every thread, detached first, then in document order, note-level ones last. */
  threads(): PlacedThread[] {
    return buildThreads(this.comments())
      .map((thread) => {
        const places = this.places.get(thread.root.id) ?? [{ status: 'document' as const }];
        return { ...thread, places, place: places[0]!, quote: thread.root.selected_text ?? thread.root.anchored_text ?? '' };
      })
      .sort((a, b) => rankOf(a.places) - rankOf(b.places));
  }

  /** The highlights of the open threads: one per place of a change, one for a comment (req-830). */
  marks(): ReviewMark[] {
    return openMarks(this.threads());
  }

  /** req-831: the settled threads' marks — a card in the lane while *Show resolved* is on, nothing in the text. */
  settledMarks(): ReviewMark[] {
    return settledMarks(this.threads());
  }

  /** req-654: the suggestions the owner rejected that no hand-over has carried to Pia yet. */
  rejectedUnhanded(): MrsfComment[] {
    return this.comments().filter((c) => isSuggestion(c) && c.resolved && c.x_drey_outcome === 'rejected' && c.x_drey_handed !== true);
  }

  /** req-654, req-849: these rejections and messages went to Pia with a send; `false` takes the mark off again (the send failed). */
  markHanded(ids: readonly string[], handed = true): void {
    for (const id of ids) {
      this.ensureSidecar().update(id, { x_drey_handed: handed ? true : null });
    }
  }

  /**
   * The edits accepting a change makes to `buffer` (the note as the tab holds it now) — every place of it, in
   * order (ADR-0113, req-830) — or `null` when the change is settled or not confirmed whole: a place whose text
   * changed under it, or that stands only somewhere else (D-280). Such a change is detached
   * until its text stands again ({@link recheck}); it stays open, only Reject is left, and nothing is written.
   */
  changesFor(id: string, buffer: string): PlaceEdit[] | null {
    const thread = this.threads().find((t) => t.root.id === id);
    if (thread === undefined || thread.root.resolved || !isSuggestion(thread.root)) {
      return null;
    }
    const places = placesOf(thread.root);
    const at = confirmedPlaces(places, buffer, pointed(thread.places) ? thread.places : this.waiting.get(id));
    if (at === null) {
      if (pointed(thread.places)) {
        this.waiting.set(id, thread.places);
      }
      this.places.set(id, detachedAll(places.length));
      return null;
    }
    this.places.set(id, at);
    this.waiting.delete(id);
    return placeEdits(places, at);
  }

  /**
   * The places of an open change one by one, for each is decided on its own: the edit it makes to `buffer`, or `null`
   * and where it stood last when its text reads differently now, whatever became of the others.
   */
  partsOf(id: string, buffer: string): readonly { readonly place: ChangePlace; readonly edit: PlaceEdit | null; readonly heldAt: number }[] {
    const root = this.sidecar?.find(id);
    const places = root === undefined ? [] : placesOf(root);
    const all = this.changesFor(id, buffer);
    if (all !== null) {
      return places.map((place, i) => ({ place, edit: all[i]!, heldAt: all[i]!.from }));
    }
    const taken: PlaceEdit[] = [];
    return places.map((place, i) => {
      const held = this.waiting.get(id)?.[i];
      const edit = this.editOf(place, buffer, held);
      const free = edit !== null && !taken.some((one) => one.from === edit.from && one.to === edit.to);
      if (free) {
        taken.push(edit);
      }
      return { place, edit: free ? edit : null, heldAt: held?.from ?? 0 };
    });
  }

  /** The edit one place makes to `buffer`; `null` when its text does not stand there. */
  editOf(place: ChangePlace, buffer: string, held?: ThreadPlace): PlaceEdit | null {
    const at = confirmedPlaces([place], buffer, [held]);
    return at === null ? null : placeEdits([place], at)[0]!;
  }

  /** Settles the places of an open change that say `words`; `false`: they are not all there any more, and nothing is settled. */
  settlePart(id: string, words: readonly string[], outcome: SuggestionOutcome, buffer: string): boolean {
    const root = this.sidecar?.find(id);
    const places = root === undefined || root.resolved ? null : placesSaying(root, words);
    if (places === null) {
      return false;
    }
    settlePlaces(this.ensureSidecar(), id, places, outcome);
    this.reanchorAll(buffer);
    return true;
  }

  /** The heading of the section a thread's first place lies in (`''` before the first heading or when detached). */
  sectionOf = (id: string, buffer: string): string => this.sectionOfPlace(id, 0, buffer);

  /** The heading of the section a thread's `index`-th place lies in (`''` before the first heading or when detached; req-830, req-831). */
  sectionOfPlace(id: string, index: number, buffer: string): string {
    const from = this.places.get(id)?.[index]?.from;
    if (from === undefined) {
      return '';
    }
    return sectionAt(buffer, lineAt(lineStarts(buffer), from)).heading;
  }

  /** Where a thread's places point now, in order (req-831: a card's rows). */
  placesOf(id: string): readonly ThreadPlace[] {
    return this.places.get(id) ?? [];
  }

  /** Settles a suggestion (ADR-0113): `resolved: true` with `x_drey_outcome`. */
  settle(id: string, outcome: SuggestionOutcome): void {
    this.ensureSidecar().update(id, { resolved: true, x_drey_outcome: outcome });
  }

  /** D-279: where the tab holds each open change ({@link heldChanges}), so an unsaved edit beside it does not hide it. */
  editorPlaces(): Map<string, HeldSpan[]> {
    const now = (id: string) => {
      const at = this.places.get(id);
      return at !== undefined && pointed(at) ? at : undefined;
    };
    return heldChanges(this.comments(), now, (id) => this.waiting.get(id));
  }

  /**
   * A change proposed from outside the tool loop (SDK `comments.suggest`), written against `buffer` (req-830), the
   * open changes placed where the tab holds them (D-279). Nothing is written over an open suggestion Drey did not
   * write (D-280) or another author's open change (D-286): the answer names them (D-284).
   */
  suggestChange(buffer: string, after: string, author: string, why = '', editor: EditorPlaces = this.editorPlaces()): ChangeWrite {
    const written = writeChange(this.ensureSidecar(), buffer, proposeTrackedChanges(buffer, after), { author, why, editor });
    this.reanchorAll(buffer);
    return written;
  }

  /**
   * Finds every thread anew in `buffer` (MRSF §7.4); an open change by the fit rule, from where `carried` (by
   * default: where the editor holds it) or, for one waiting, `held` last had it.
   */
  reanchorAll(
    buffer: string,
    carried: ReadonlyMap<string, readonly ThreadPlace[]> = this.places,
    held: ReadonlyMap<string, readonly ThreadPlace[]> = this.waiting,
  ): void {
    ({ places: this.places, waiting: this.waiting } = placeAll(buildThreads(this.comments()), buffer, carried, held));
  }

  /** An edit moved the text: where each waiting change was last held moves with it (`map` is the edit's). */
  mapWaiting(map: (pos: number, assoc: -1 | 1) => number): void {
    this.waiting = new Map([...this.waiting].map(([id, last]) => [id, mapHeld(last, map)]));
  }

  /** Whether an open change cannot be placed now and is looked for again when the text changes. */
  get hasWaiting(): boolean {
    return this.waiting.size > 0;
  }

  /**
   * The text changed: every open change that could not be placed is looked for again by the fit rule — where it was
   * last held, at its recorded place, or at the one place its words occur. One line table for the pass. Returns
   * whether one came back. Nothing is written.
   */
  recheck(buffer: string): boolean {
    if (this.waiting.size === 0) {
      return false;
    }
    const found = refind(this.waiting, (id) => this.sidecar?.find(id), buffer);
    for (const [id, at] of found) {
      this.places.set(id, at);
    }
    return found.size > 0;
  }

  /**
   * The editor moved the marks. Returns `true` when a passage collapsed to
   * nothing (its text was replaced wholesale) — the caller re-anchors then.
   */
  applyMapped(marks: readonly ReviewMark[]): boolean {
    let collapsed = false;
    const seen = new Map<string, number>();
    for (const mark of marks) {
      // The marks of one change come in the order of its places.
      const i = seen.get(mark.id) ?? 0;
      seen.set(mark.id, i + 1);
      const places = this.places.get(mark.id);
      const place = places?.[i];
      if (places !== undefined && place !== undefined) {
        places[i] = { ...place, from: mark.from, to: mark.to };
        collapsed ||= mark.to === mark.from && place.to !== place.from;
      }
    }
    return collapsed;
  }

  /** A new thread on `[from, to)` of `buffer`; returns its id. */
  addComment(range: { from: number; to: number }, author: string, text: string, buffer: string): string {
    const id = newCommentId();
    const span = spanOf(buffer, range.from, range.to);
    this.ensureSidecar().add({
      id,
      author,
      timestamp: mrsfTimestamp(),
      text,
      resolved: false,
      ...span,
      selected_text: buffer.slice(range.from, range.to),
    });
    this.places.set(id, [{ status: 'exact', from: range.from, to: range.to }]);
    return id;
  }

  /** A reply in the thread of `rootId`. */
  reply(rootId: string, author: string, text: string): string {
    const id = newCommentId();
    this.ensureSidecar().add({ id, author, timestamp: mrsfTimestamp(), text, resolved: false, reply_to: rootId });
    return id;
  }

  /**
   * Resolves or reopens a thread (its root; MRSF §9: replies keep their own state). A reopened change (D-283) loses
   * its outcome and is placed in `buffer`. An accepted one stays settled (its text is in the note), and one whose
   * passage in `buffer` carries an open change stays settled too: the answer is that change ({@link reopenBlock}).
   */
  setResolved(rootId: string, resolved: boolean, buffer?: string): ReopenBlock | null {
    const root = this.sidecar?.find(rootId);
    if (resolved || root === undefined || !isSuggestion(root)) {
      this.ensureSidecar().update(rootId, { resolved });
      return null;
    }
    const block = buffer === undefined ? null : reopenBlock(this.sidecar!, rootId, buffer, this.editorPlaces());
    if (root.x_drey_outcome !== 'accepted' && block === null) {
      this.ensureSidecar().update(rootId, { resolved: false, x_drey_outcome: null, x_drey_handed: null });
      if (buffer !== undefined) {
        this.reanchorAll(buffer);
      }
    }
    return block;
  }

  /** Deletes one comment; its replies are promoted (MRSF §9.1). */
  remove(id: string): void {
    this.ensureSidecar().remove(id);
    this.places.delete(id);
  }

  /**
   * Brings the line fields of every placed thread up to date with `text`
   * (the note as saved) and records `anchored_text` where the passage
   * changed — on a change's first place and on each of its further places
   * (req-830); `selected_text` is never touched (MRSF §7.3). Returns whether
   * anything changed.
   */
  syncLineFields(text: string): boolean {
    if (this.sidecar === null) {
      return false;
    }
    let changed = false;
    for (const thread of buildThreads(this.comments())) {
      const at = this.places.get(thread.root.id) ?? [];
      const patch = syncPatch(thread.root, at, text);
      if (patch !== null) {
        this.sidecar.update(thread.root.id, patch);
        changed = true;
        this.places.set(thread.root.id, rekeyed(at, placesOf(this.sidecar.find(thread.root.id)!)));
      }
    }
    return changed;
  }

  /** The sidecar's text to write, or `null` when no comment is left (the file goes). */
  serialize(): string | null {
    return this.sidecar === null || this.sidecar.isEmpty ? null : this.sidecar.toString();
  }

  private ensureSidecar(): MrsfSidecar {
    if (this.failure !== null) {
      throw new Error(`review-sidecar.read-only.${this.failure.reason}`);
    }
    this.sidecar ??= MrsfSidecar.create(this.notePath);
    return this.sidecar;
  }
}
