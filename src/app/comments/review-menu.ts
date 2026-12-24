import { ChangeDetectionStrategy, Component, ElementRef, computed, inject, input, signal, viewChild } from '@angular/core';
import { EditorPrefsService, type ReviewMarkup } from '../editor/editor-prefs.service';
import { I18nPipe, I18nService } from '../i18n';
import { Icon } from '../icons/icon';
import type { MessageKey } from '../../../shared/i18n';
import { isSuggestion } from '../../../shared/review';
import { docKey } from '../services/open-doc';
import { CommentsService } from './comments.service';
import { SuggestionsService } from './suggestions.service';
import { OverlayGuardDirective } from '../services/overlay-guard.directive';

/** The menu's width (board F). */
const MENU_WIDTH = 248;
/** The three ways to show a note's comments and changes, in the menu's order (board E, F). */
const STATES: readonly ReviewMarkup[] = ['simple', 'all', 'hidden'];
const STATE_KEYS: Readonly<Record<ReviewMarkup, MessageKey>> = {
  simple: 'comments.display.simple',
  all: 'comments.display.all',
  hidden: 'comments.display.hidden',
};

/**
 * The one control of a note's comments and changes (req-831; the concept of req-776 D3 and D8; board F): in the
 * meta bar beside the mode button, while the note has a thread — the count of the open cards, its state in the
 * title, and the menu: *Simple markup*, *All markup* and *Hidden* (one choice for the machine, like the line
 * numbers), *Show resolved*, *Accept all* and *Reject all*. A note without a thread has no button; *Comment* in
 * the context menu still starts one. *Review* would be the shorter name — it is taken: the review pass on a
 * concept. Before it, req-849's *Send to Pia*: the owner's comments and replies Pia has not had, counted, sent in
 * one turn on a click; while she answers it is her Stop.
 *
 * `vaultId` and `path` name the document the editor shows: the control is its pane's, not the active note's.
 */
@Component({
  selector: 'app-review-menu',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [I18nPipe, Icon, OverlayGuardDirective],
  templateUrl: './review-menu.html',
  styleUrl: './review-menu.css',
  host: { '(document:keydown.escape)': 'close()' },
})
export class ReviewMenu {
  readonly vaultId = input.required<string | null>();
  readonly path = input.required<string>();

  protected readonly comments = inject(CommentsService);
  private readonly suggestions = inject(SuggestionsService);
  private readonly prefs = inject(EditorPrefsService);
  private readonly i18n = inject(I18nService);
  private readonly button = viewChild<ElementRef<HTMLButtonElement>>('button');

  protected readonly markup = computed(() => this.prefs.reviewMarkup());
  protected readonly showResolved = computed(() => this.comments.showResolved());
  protected readonly expandAll = computed(() => this.comments.expandAll());
  protected readonly isOpen = signal(false);
  protected readonly menuAt = signal({ x: 0, y: 0 });
  protected readonly states = STATES;

  private readonly threads = computed(() => {
    this.comments.revision();
    const key = this.key();
    return key === null ? [] : (this.comments.loadedFor(key)?.threads() ?? []);
  });

  private readonly key = computed(() => (this.path() === '' ? null : docKey(this.vaultId(), this.path())));

  /** req-849: how many of his messages wait for a send — the send button stands while there are any and someone answers. */
  protected readonly unsentCount = computed(() => (this.comments.canSend() ? this.comments.unsentCount(this.key()) : 0));
  protected readonly sending = computed(() => this.comments.isSending(this.key()));

  protected send(): void {
    void this.comments.sendAll(this.key());
  }

  protected stopSend(): void {
    this.comments.stopSend(this.key());
  }

  /**
   * req-832: what the Comments panel said at its top — the note's comments file cannot be read, or the last write
   * failed — now a quiet warning in the bar, the sentence its title.
   */
  protected readonly notice = computed<string | null>(() => {
    this.comments.revision();
    const key = this.key();
    const failure = key === null ? null : (this.comments.loadedFor(key)?.failure ?? null);
    if (failure !== null) {
      return failure.reason === 'version'
        ? this.i18n.t('comments.unreadable.version', { version: failure.version })
        : this.i18n.t('comments.unreadable.invalid');
    }
    return this.comments.writeFailed(key) ? this.i18n.t('comments.write_failed') : null;
  });

  /** The button stands while the note has a thread (board F). */
  protected readonly shown = computed(() => this.threads().length > 0);

  /** The open cards: a thread that is not settled. */
  protected readonly openCount = computed(() => this.threads().filter((t) => !t.root.resolved).length);

  /** The note's open changes — one id per change — when its comments can be written. */
  private readonly writable = computed(() => {
    this.comments.revision();
    const key = this.key();
    return key !== null && this.comments.loadedFor(key)?.writable === true;
  });
  protected readonly canSettleAll = computed(() => this.writable() && this.openChanges().length > 0);
  private readonly openChanges = computed(() => this.threads().filter((t) => !t.root.resolved && isSuggestion(t.root)).map((t) => t.root.id));

  protected readonly stateKey = STATE_KEYS;

  protected title(): string {
    return this.i18n.t('comments.display.title', { state: this.i18n.t(STATE_KEYS[this.markup()]), count: this.openCount() });
  }

  protected toggle(): void {
    if (this.isOpen()) {
      this.close();
      return;
    }
    const rect = this.button()?.nativeElement.getBoundingClientRect();
    this.menuAt.set({ x: Math.max(8, (rect?.right ?? MENU_WIDTH) - MENU_WIDTH), y: (rect?.bottom ?? 0) + 4 });
    this.isOpen.set(true);
  }

  protected close(): void {
    this.isOpen.set(false);
  }

  protected setMarkup(state: ReviewMarkup): void {
    this.prefs.setReviewMarkup(state);
    this.close();
  }

  protected toggleResolved(): void {
    this.comments.showResolved.set(!this.comments.showResolved());
    this.close();
  }

  protected toggleExpandAll(): void {
    this.comments.expandAll.set(!this.comments.expandAll());
    this.close();
  }

  /** Every open change of the note goes into its tab, one undo step, one write (board F). */
  protected acceptAll(): void {
    this.close();
    void this.suggestions.accept(this.openChanges(), this.key());
  }

  protected rejectAll(): void {
    this.close();
    void this.suggestions.reject(this.openChanges(), this.key());
  }
}
