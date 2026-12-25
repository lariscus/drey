import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { isSuggestion, placesOf } from '../../../shared/review';
import type { MessageKey } from '../../../shared/i18n';
import { I18nPipe, I18nService } from '../i18n';
import { Icon, type IconName } from '../icons/icon';
import { ConfirmDialogService } from '../services/confirm-dialog.service';
import { CARD_COMMENTS, type CardThreads } from './card-comments';
import type { PlacedThread } from './review-doc';
import { linkSegments, type TextSegment } from './comment-format';
import { SuggestionsService } from './suggestions.service';
import { OverlayGuardDirective } from '../services/overlay-guard.directive';

/** The mark id of the passage a new comment is being written on. */
export const DRAFT = 'draft';

/** One place of a change as a card lists it (board C, *The places, open*). */
export interface PlaceRow {
  readonly section: string;
  readonly before: string;
  readonly after: string;
  readonly insert: boolean;
}

/** What a card shows: a thread's card, or the composer (`thread` null). */
export interface LaneEntry {
  readonly id: string;
  /** Where its first line stands, from the top of the lane; a detached thread has no line and stands first. */
  readonly top: number;
  readonly thread: PlacedThread | null;
  readonly change: boolean;
  readonly resolved: boolean;
  readonly detached: boolean;
  readonly places: readonly PlaceRow[];
}

/** The composer's entry, at `top`. */
export function draftEntry(top: number): LaneEntry {
  return { id: DRAFT, top, thread: null, change: false, resolved: false, detached: false, places: [] };
}

/**
 * A thread's entry: `top` where its line stands, `undefined` without one. `text` is the note as the view holds it.
 * A detached thread of a note has no line; one of a plugin's document may still stand at its heading.
 */
export function threadEntry(review: CardThreads, thread: PlacedThread, text: string, top: number | undefined): LaneEntry {
  const change = isSuggestion(thread.root);
  return {
    id: thread.root.id,
    top: top ?? -1,
    thread,
    change,
    resolved: thread.root.resolved,
    detached: top === undefined || thread.place.status === 'detached',
    places: change
      ? placesOf(thread.root).map(
          (place, index): PlaceRow => ({
            section: review.sectionOfPlace(thread.root.id, index, text),
            before: place.insertAfter ? '' : (place.selected_text ?? place.anchored_text ?? ''),
            after: place.proposed,
            insert: place.insertAfter,
          }),
        )
      : [],
  };
}

/** The words of a change's row: the first of them, cut where a line of the lane could not show more. */
function shorten(text: string): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > 80 ? `${flat.slice(0, 80)}…` : flat;
}

/**
 * One card of a note's comments and changes (req-831, req-832; boards A, C, D, G, H): a
 * change — who, the reason, its places, Accept, Reject and Reply — a comment — who, the remark, the thread, Reply,
 * Resolve and, under ⋯, Delete — or the composer. A card is the one place of a thread's actions; the reply field
 * and the composer open in the card, and a reply only writes: the note bar's *Send to Pia* sends (req-849).
 *
 * It stands in the lane beside the text (`ReviewLane`, which places it) or in the text under its passage
 * (`ReviewInlineCards`, `inline`): there it is a row — who, and the first words of the reason or the remark — until
 * it is the open one (`open`), then the full card. In the lane the pointer on a card makes it the active one — its
 * places are marked in the text — until it leaves; a click or the keyboard focus inside keeps it. A card in the text
 * is marked by a click only: marking moves the lines the card stands under, so the pointer would lose the card it
 * rests on and the two states would chase each other. Nothing follows the caret.
 */
@Component({
  selector: 'app-review-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [I18nPipe, Icon, OverlayGuardDirective],
  templateUrl: './review-card.html',
  styleUrl: './review-card.css',
  host: {
    '[class.change]': 'entry().change',
    '[class.done]': 'entry().resolved',
    '[class.act]': 'isActive()',
    '[class.open]': 'placesOpen() && !folded()',
    '[class.long]': 'long()',
    '[class.composer]': 'entry().thread === null',
    '[class.inline]': 'inline()',
    '[class.fold]': 'folded()',
    '[attr.data-card]': 'entry().id',
    '(pointerenter)': 'onPointer(true)',
    '(pointerleave)': 'onPointer(false)',
    '[attr.tabindex]': 'rowTabindex()',
    '[attr.role]': "folded() ? 'button' : null",
    '[attr.aria-expanded]': 'rowExpanded()',
    '(focusin)': 'onFocusIn()',
    '(click)': 'activate()',
    '(keydown)': 'onKey($event)',
  },
})
export class ReviewCard {
  readonly entry = input.required<LaneEntry>();
  /** The note the card belongs to. */
  readonly key = input.required<string | null>();
  /** req-832: the card stands in the text, not in the lane. */
  readonly inline = input(false);
  /** The full card, not the row — in the text and in the lane alike: one open card, the others rows. */
  readonly open = input(true);
  /** Whether the open card can fold back to its row: not while the lane shows every card (*Expand all cards*). */
  readonly foldable = input(true);
  /** In the lane: the author stands on a line of its own (`LaneCardMeasure`). */
  readonly long = input(false);

  protected readonly comments = inject(CARD_COMMENTS);
  private readonly suggestions = inject(SuggestionsService);
  private readonly i18n = inject(I18nService);
  private readonly confirm = inject(ConfirmDialogService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly replyField = viewChild<ElementRef<HTMLTextAreaElement>>('replyField');
  private readonly draftField = viewChild<ElementRef<HTMLTextAreaElement>>('draftField');

  protected readonly placesOpen = signal(false);
  protected readonly menuOpen = signal(false);

  /** Not the open one: the row (board H, pin 3). */
  protected readonly folded = computed(() => !this.open() && this.entry().thread !== null);

  /** A row says it is a collapsed control; an open card says nothing. */
  protected rowExpanded(): false | null {
    return this.folded() ? false : null;
  }
  /** In the lane a row is one of its places: where the keyboard stops; an open card keeps the focus it has but is not a stop of its own. */

  protected readonly rowTabindex = computed<number | null>(() => (this.inline() ? null : this.folded() ? 0 : -1));

  /** In the lane a change's row says what it changes — the old words struck, the new beside them — not its reason. */
  protected readonly rowChange = computed(() => {
    const entry = this.entry();
    const place = entry.places[0];
    return this.inline() || !entry.change || place === undefined ? null : { before: shorten(place.before), after: shorten(place.after) };
  });

  /** The row's words: the first of the reason or the remark. */
  protected readonly tease = computed(() => (this.entry().thread?.root.text ?? '').replace(/\s+/g, ' ').trim());

  constructor() {
    this.closeMenuOutside();
    // The lane keeps a card open while its menu is: the menu is the user's, the card is not folded under it.
    effect((onCleanup) => {
      if (this.menuOpen()) {
        const id = this.entry().id;
        this.comments.menuFor.set(id);
        onCleanup(() => {
          if (this.comments.menuFor() === id) {
            this.comments.menuFor.set(null);
          }
        });
      }
    });
    // *Reply*: the field is in the card and takes the focus.
    effect(() => {
      if (this.comments.replyFocus() > 0 && this.comments.replyFor() === this.entry().id) {
        setTimeout(() => this.replyField()?.nativeElement.focus());
      }
    });
    // The composer opens with its field focused.
    afterNextRender(() => {
      const field = this.entry().thread === null ? this.draftField() : undefined;
      if (field !== undefined) {
        setTimeout(() => field.nativeElement.focus());
      }
    });
  }

  /** Whether the note's comments file can be written — the actions that settle a change are there only then. */
  protected writable(): boolean {
    const key = this.key();
    this.comments.revision();
    return key !== null && this.comments.loadedFor(key)?.writable === true;
  }

  /** The words begun in this card's field before it was drawn. */
  protected begun(): string {
    return untracked(() => this.comments.typed?.(this.entry().id) ?? '');
  }

  protected onType(field: HTMLTextAreaElement): void {
    this.comments.type?.(this.entry().id, field.value);
  }

  /** What the document's owner says of the thread, under its replies. */
  protected notes(): readonly { readonly icon: IconName | null; readonly text: string }[] {
    this.comments.revision();
    return (this.comments.notesOf?.(this.entry().id) ?? []).map(({ icon, text }) => ({ icon: (icon ?? null) as IconName | null, text }));
  }

  protected mayRemove(): boolean {
    this.comments.revision();
    return this.comments.mayRemove?.(this.entry().id) ?? true;
  }

  protected detachedTitle(): MessageKey {
    return this.entry().change ? 'comments.detached.change' : this.comments.onDocument === true ? 'comments.detached.document' : 'comments.detached.title';
  }

  /** What a settled card says under its text (board D): accepted, rejected, superseded, resolved. */
  protected outcome(): { readonly icon: IconName; readonly label: MessageKey } {
    const entry = this.entry();
    if (entry.change && entry.thread?.root.x_drey_outcome === 'accepted') {
      return { icon: 'check', label: 'comments.accepted' };
    }
    if (entry.change && entry.thread?.root.x_drey_outcome === 'rejected') {
      return { icon: 'x', label: 'comments.rejected' };
    }
    if (entry.change && entry.thread?.root.x_drey_outcome === 'superseded') {
      // D-280: a later change met it without rewriting it.
      return { icon: 'refresh-cw', label: 'comments.superseded' };
    }
    return { icon: 'archive', label: 'comments.resolved' };
  }

  /** The pointer's card, or the active one — its places are marked in the text; a settled card is never it. */
  protected isActive(): boolean {
    const entry = this.entry();
    if (entry.resolved || entry.thread === null) {
      return false;
    }
    const key = this.key();
    const hovered = this.comments.hovered();
    return (hovered !== null && hovered.key === key && hovered.id === entry.id) || (key === this.comments.currentKey() && this.comments.activeId() === entry.id);
  }

  protected onPointer(on: boolean): void {
    if (this.entry().thread !== null && !this.inline()) {
      this.comments.hover(this.key(), on ? this.entry().id : null);
    }
  }

  /** A row takes no card's place by being tabbed through: Enter or Space opens it (a card that is open is active on focus, as before). */
  protected onFocusIn(): void {
    if (!this.folded()) {
      this.activate();
    }
  }

  protected onKey(event: KeyboardEvent): void {
    if (this.folded() && event.target === this.host.nativeElement && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      this.activate();
    }
  }

  protected activate(): void {
    const entry = this.entry();
    if (entry.thread !== null && this.key() === this.comments.currentKey() && this.comments.activeId() !== entry.id) {
      this.comments.activate(entry.id);
    }
  }

  /** A click on the active card's head, outside its actions, folds it. */
  protected onHead(event: MouseEvent): void {
    const entry = this.entry();
    const active = this.key() === this.comments.currentKey() && this.comments.activeId() === entry.id;
    if (this.foldable() && active && !(event.target instanceof Element && event.target.closest('.acts') !== null)) {
      this.foldBack(event);
    }
  }

  /** The open card becomes its row again — no card is the active one, so nothing is marked. */
  protected foldBack(event: MouseEvent): void {
    event.stopPropagation();
    this.comments.activate(null);
  }

  protected togglePlaces(event: MouseEvent): void {
    event.stopPropagation();
    this.placesOpen.update((open) => !open);
  }

  protected segments(text: string): TextSegment[] {
    return linkSegments(text);
  }

  protected openLink(event: MouseEvent, href: string): void {
    event.preventDefault();
    event.stopPropagation();
    void window.dreyApi.openExternal(href);
  }

  protected accept(event: MouseEvent): void {
    event.stopPropagation();
    void this.suggestions.accept([this.entry().id], this.key());
  }

  protected reject(event: MouseEvent): void {
    event.stopPropagation();
    void this.suggestions.reject([this.entry().id], this.key());
  }

  protected requestReply(): void {
    this.comments.requestReply(this.entry().id, this.key());
  }

  protected closeReply(): void {
    this.comments.replyFor.set(null);
  }

  protected send(field: HTMLTextAreaElement): void {
    const text = field.value.trim();
    if (text === '') {
      return;
    }
    const entry = this.entry();
    // Where the words are kept outside the card, they and the field stay until the reply is.
    if (this.comments.type === undefined) {
      field.value = '';
      this.comments.replyFor.set(null);
    }
    // req-849: either way the reply is only written; the note bar's Send to Pia sends it.
    void (entry.change ? this.suggestions.reply(entry.id, text, this.key()) : this.comments.reply(entry.id, text, this.key()));
  }

  protected resolve(event: MouseEvent): void {
    event.stopPropagation();
    void this.comments.setResolved(this.entry().id, true, this.key());
  }

  protected reopen(event: MouseEvent): void {
    event.stopPropagation();
    void this.comments.setResolved(this.entry().id, false, this.key());
  }

  /** A place's row in a change's card: the view scrolls to that place. */
  protected jump(event: MouseEvent, index: number): void {
    event.stopPropagation();
    this.comments.revealPlace(this.entry().id, index);
  }

  protected onDraftKey(event: KeyboardEvent, field: HTMLTextAreaElement): void {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void this.comments.submitDraft(field.value);
    } else if (event.key === 'Escape' && field.value === '') {
      event.preventDefault();
      this.comments.dropDraft();
    }
  }

  protected onReplyKey(event: KeyboardEvent, field: HTMLTextAreaElement): void {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      this.send(field);
    } else if (event.key === 'Escape') {
      this.closeReply();
      field.blur();
    }
  }

  protected toggleMenu(event: MouseEvent): void {
    event.stopPropagation();
    this.menuOpen.update((open) => !open);
  }

  /**
   * req-849: a card's ⋯ menu closes like the app's other menus — on a pointer-down outside it, on the focus moving
   * out of it (into the reply field, the text) and on Escape. Captured, so a surface that stops the event still closes it.
   */
  private closeMenuOutside(): void {
    const outside = (event: Event): void => {
      if (!this.menuOpen()) {
        return;
      }
      const anchor = this.host.nativeElement.querySelector('.menu-anchor.open');
      if (anchor === null || !(event.target instanceof Node) || !anchor.contains(event.target)) {
        this.menuOpen.set(false);
      }
    };
    const escape = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && this.menuOpen()) {
        this.menuOpen.set(false);
      }
    };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('focusin', outside, true);
    document.addEventListener('keydown', escape, true);
    inject(DestroyRef).onDestroy(() => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('focusin', outside, true);
      document.removeEventListener('keydown', escape, true);
    });
  }

  protected async onDelete(): Promise<void> {
    const thread = this.entry().thread;
    if (thread === null) {
      return;
    }
    this.menuOpen.set(false);
    const ok = await this.confirm.confirm({
      title: this.i18n.t('comments.delete.title'),
      message: this.i18n.t(this.comments.onDocument === true ? 'comments.delete.document' : 'comments.delete.message', { replies: thread.replies.length }),
      confirmLabel: this.i18n.t('comments.delete.confirm'),
      danger: true,
    });
    if (ok) {
      for (const reply of [...thread.replies].reverse()) {
        await this.comments.remove(reply.id, this.key());
      }
      await this.comments.remove(thread.root.id, this.key());
    }
  }
}
