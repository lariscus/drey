import { Injectable, Injector, inject } from '@angular/core';
import { overlapping, sameChange, standsAlready } from '../../../shared/change-blocks';
import { linkedPictures } from '../../../shared/drawn-pictures';
import { EditorService } from '../services/editor.service';
import { docKey, takesNoText } from '../services/open-doc';
import { canCarryReview, isSuggestion, proposalOf, type ChangeWrite } from '../../../shared/review';
import type { CommentSuggestRefusal, CommentSuggestResult } from '../../../shared/plugin-api/renderer';
import { I18nService } from '../i18n';
import { ToastService } from '../states';
import type { ClosedNote } from './closed-note';
import { CommentsService } from './comments.service';
import { ProposalsService } from './proposals';
import type { PlaceEdit, ReviewDoc } from './review-doc';

/**
 * The changes on a note as the rest of the app asks for them (ADR-0113, req-404, req-830): a plugin proposes a text or
 * takes every open change of a note that is open, the cards and the comments menu accept and reject by thread. What a
 * press on a proposal does is `proposals/proposals.service.ts`; a reply on a change goes back to the Assistant with the
 * note bar's *Send to Pia* (req-849), and she rewrites that change.
 */
@Injectable({ providedIn: 'root' })
export class SuggestionsService {
  private readonly comments = inject(CommentsService);
  private readonly editor = inject(EditorService);
  private readonly i18n = inject(I18nService);
  private readonly toasts = inject(ToastService);
  private readonly injector = inject(Injector);

  /** `key` names the note the changes belong to (req-831: the lane of a side column's note); the active one by default. */
  async accept(ids: readonly string[], key: string | null = this.comments.currentKey()): Promise<void> {
    const proposals = this.injector.get(ProposalsService);
    await (key === null ? undefined : proposals.accept(key, proposals.idsOf(key, ids)));
  }

  /** What each change of the note proposes as it is drawn now; null: the note's comments are not drawn yet. */
  private shown(key: string | null): ReadonlyMap<string, string> | null {
    const review = key === null ? null : this.comments.loadedFor(key);
    return review === null ? null : new Map(review.threads().map(({ root }) => [root.id, proposalOf(root)]));
  }

  /**
   * The changes among `ids` that still propose what was `shown`. A change keeps its id when some of its places are
   * taken back, so one that reads differently now is held back: it is drawn anew, and he is told.
   */
  private asShown(review: ReviewDoc, ids: readonly string[], shown: ReadonlyMap<string, string> | null): readonly string[] {
    if (shown === null) {
      return ids;
    }
    const open = new Map(review.threads().filter(({ root }) => !root.resolved && isSuggestion(root)).map(({ root }) => [root.id, proposalOf(root)]));
    const changed = new Set(ids.filter((id) => open.has(id) && open.get(id) !== shown.get(id)));
    if (changed.size > 0) {
      this.toasts.show({ text: this.i18n.t('comments.suggest.changed', { count: changed.size }), kind: 'error' });
    }
    return ids.filter((id) => !changed.has(id));
  }

  async reject(ids: readonly string[], key: string | null = this.comments.currentKey()): Promise<void> {
    const proposals = this.injector.get(ProposalsService);
    await (key === null ? undefined : proposals.reject(key, proposals.idsOf(key, ids)));
  }

  /** The open changes of the active note, in document order — one id per change, whatever its places. */
  openIds(): string[] {
    return [...new Set(this.comments.current()?.marks().filter((m) => m.kind === 'suggestion').map((m) => m.id) ?? [])];
  }

  /** A reply on a change (req-654, req-675): the change stays open; the reply goes to Pia with the next *Send to Pia* (req-849). */
  async reply(rootId: string, text: string, key: string | null = this.comments.currentKey()): Promise<void> {
    await this.comments.reply(rootId, text, key);
  }

  /**
   * `comments.suggest` (SDK 1.78): a plugin's proposed text for a note — an
   * Action's result, an answer without tools — becomes one change against
   * the note as its tab shows it, with `why` as its reason when the plugin
   * gives one (req-830); for a note that is open in no tab, against its text on disk. Answers how many places were
   * written and, when nothing can be proposed there or the store refused the change, why (D-284).
   */
  async suggest(request: { vaultId: string | null; path: string; after: string; author: string; why?: string }): Promise<CommentSuggestResult> {
    const key = docKey(request.vaultId, request.path);
    const note = await this.noteFor(key, request);
    if (note?.review?.writable !== true) {
      const words = this.i18n.t(note === null ? 'comments.suggest.refused.no_note' : 'comments.suggest.refused.unreadable', { path: request.path });
      return { places: 0, refused: { reason: 'unavailable', author: '', passage: '', words } };
    }
    // A proposal is drawn in the note before he decides about it.
    const allowed = linkedPictures(note.text, request.after.replace(/\r\n/g, '\n'));
    if ('refused' in allowed) {
      return { places: 0, refused: { reason: 'unavailable', author: '', passage: '', words: this.i18n.t('comments.suggest.refused.loads', { path: request.path }) } };
    }
    const written = note.review.suggestChange(note.text, allowed.text, request.author, request.why ?? '');
    if (written.places > 0) {
      await note.persist();
    }
    return { places: written.places, refused: this.refusal(written, request.path) };
  }

  /** The note a change is proposed for, in its tab or on disk; null when it is no saved Markdown note of a vault. */
  private async noteFor(key: string, at: { readonly vaultId: string | null; readonly path: string }): Promise<(ClosedNote & { persist(): Promise<void> }) | null> {
    if (at.vaultId === null || !canCarryReview(at.path)) {
      return null;
    }
    const doc = this.editor.docFor(key);
    if (doc === null) {
      const closed = await this.comments.closedNote(key);
      return closed === null ? null : { ...closed, persist: () => this.comments.persistClosed(key, closed) };
    }
    const review = this.comments.canComment(at.vaultId, at.path) ? await this.comments.latest(key) : undefined;
    // Read after the comments: he may have typed meanwhile.
    return review === undefined ? null : { review, text: this.editor.docFor(key)?.bufferContent ?? doc.bufferContent, persist: () => this.comments.persist(key) };
  }

  /** D-284: the store's refusal of a change, in the owner's words; null when it wrote or found nothing to write. */
  private refusal(written: ChangeWrite, path: string): CommentSuggestRefusal | null {
    const held = written.heldBy[0];
    if (held !== undefined) {
      const author = held.comment.author;
      return { reason: 'author', author, passage: held.passage, words: this.i18n.t('comments.suggest.refused.author', { path, author }) };
    }
    const foreign = written.refusedBy[0];
    if (foreign !== undefined) {
      return { reason: 'foreign', author: foreign.author, passage: foreign.selected_text ?? '', words: this.i18n.t('comments.suggest.refused.foreign', { path }) };
    }
    return null;
  }

  /**
   * SDK 1.116 (req-684, D29): every open change of a note open in a tab goes into its buffer, as *Accept all*
   * does for the active note — through a surface that shows it (one undo step there), else straight into the
   * tab's buffer. A change that cannot be placed stays open. Answers how many went in and how many comment
   * threads stay open; null when no tab holds the note.
   */
  async acceptOpen(vaultId: string, path: string): Promise<{ accepted: number; comments: number } | null> {
    const key = docKey(vaultId, path);
    const doc = this.editor.docFor(key);
    if (doc === null) {
      return null;
    }
    const shown = this.shown(key);
    const review = await this.comments.latest(key);
    if (review === undefined || !review.writable || takesNoText(doc)) {
      return { accepted: 0, comments: 0 };
    }
    const view = this.comments.viewOf(key);
    const buffer = view?.state.doc.toString() ?? doc.bufferContent;
    const { kept, settled, refused } = planAcceptance(review, this.asShown(review, openChangeIds(review), shown), buffer);
    if (refused.length > 0) {
      this.comments.refresh(key);
    }
    if (kept.length > 0) {
      if (view !== undefined) {
        view.dispatch({ changes: kept, userEvent: 'input.suggestion' });
      } else {
        let text = buffer;
        // Last first, so the offsets of the ones before hold; `kept` is in text order with ties as the view applies
        // them, so two insertions at one point come out in the same order as through a surface.
        for (const change of [...kept].reverse()) {
          text = text.slice(0, change.from) + change.insert + text.slice(change.to);
        }
        this.editor.updateBuffer(key, text);
      }
    }
    if (settled.length > 0) {
      for (const id of settled) {
        review.settle(id, 'accepted');
      }
      await this.comments.persist(key);
    }
    const comments = review.threads().filter((t) => !t.root.resolved && !isSuggestion(t.root)).length;
    return { accepted: settled.length, comments };
  }

  /** SDK 1.106 (req-654): how many open changes a note's sidecar holds — the release's foot counts them. */
  async openChangeCount(vaultId: string, path: string): Promise<number> {
    const loaded = this.comments.loadedFor(docKey(vaultId, path));
    if (loaded !== null) {
      // Every open change waits for him, a detached one too (only Reject is left for it): as the cards and the button count.
      return openChangeIds(loaded).length;
    }
    const text = await Promise.resolve()
      .then(() => window.dreyApi.readReviewSidecar(vaultId, path))
      .catch(() => null);
    if (text === null) {
      return 0;
    }
    const { MrsfSidecar } = await import('../../../shared/review');
    const read = MrsfSidecar.parse(text);
    return read.ok ? read.sidecar.comments().filter((c) => isSuggestion(c) && !c.resolved).length : 0;
  }
}

/** The open changes of a note, in document order — one id per change (req-830); `placed`: only those found in the text. */
function openChangeIds(review: ReviewDoc, placed = false): string[] {
  return review
    .threads()
    .filter((t) => !t.root.resolved && isSuggestion(t.root) && (!placed || t.places.every((place) => place.from !== undefined)))
    .map((t) => t.root.id);
}

/**
 * The edits accepting `ids` makes to `buffer`, and the changes that go in
 * whole: every place of a change (req-830), in one undo step. A change with a
 * place that no longer fits the text (`refused`, D-280)
 * or that overlaps an earlier edit cannot go in: it stays open, never in part. One whose text the note has already, or
 * that brings the same as an earlier one, is settled and puts nothing in a second time.
 */
function planAcceptance(review: ReviewDoc, ids: Iterable<string>, buffer: string): { kept: PlaceEdit[]; settled: string[]; refused: string[] } {
  const changes: { id: string; places: PlaceEdit[] }[] = [];
  const refused: string[] = [];
  const placed = new Set(openChangeIds(review, true));
  const settled: string[] = [];
  for (const id of ids) {
    const open = placed.has(id);
    const places = review.changesFor(id, buffer);
    if (places === null) {
      refused.push(...(open ? [id] : []));
      continue;
    }
    // Compared with those that go in: the text of one that is left out is nowhere.
    const [stands, over] = [standsAlready(buffer, places) || changes.some((one) => sameChange(buffer, one.places, places)), changes.some((one) => one.places.some((a) => places.some((b) => overlapping(a, b))))];
    if (!stands && !over) {
      changes.push({ id, places });
    }
    if (stands || !over) {
      settled.push(id);
    }
  }
  // In the order of the text, whatever the order of the changes: one transaction, and a buffer edited last first.
  const kept = changes.flatMap(({ places }) => places).sort((a, b) => a.from - b.from || a.to - b.to);
  return { kept, settled, refused };
}
