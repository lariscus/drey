import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterNextRender, computed, inject, input, signal, viewChild } from '@angular/core';
import { EditorView } from '@codemirror/view';
import { I18nPipe, I18nService } from '../i18n';
import { Icon } from '../icons/icon';
import { OverlayGuardDirective } from '../services/overlay-guard.directive';
import { docKey } from '../services/open-doc';
import { ChangesService } from './changes.service';
import type { ChangeBase } from './note-change';
import { scrollToPlace } from './scroll-to-place';

/** Under this width of the note's head the path goes and the count is short. */
const NARROW_PX = 560;
/** Under this one the path goes too while the bar has more to say: several requests, or text not saved yet. */
const CROWDED_PX = 760;
/** Under this one the arrows go: Undo and Done stay within reach. */
const ARROWS_PX = 380;
/** With the proposals beside it: under the first the path, the arrows and the words go, under the second the two views. */
const BOTH_PX = 1100;
const TIGHT_PX = 860;
/** The menu's width, as its style has it. */
const MENU_WIDTH = 248;

/**
 * What a request changed in this note, in the note's own head: how many places, the finished text or the comparison,
 * the way from place to place, Undo and Done. It stands until he says Done or nothing of the change is left.
 */
@Component({
  selector: 'app-change-bar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [I18nPipe, Icon, OverlayGuardDirective],
  templateUrl: './change-bar.html',
  styleUrl: './change-bar.css',
  host: { '[class.shown]': 'note() !== null', '[class.alone]': 'alone()', '(document:keydown.escape)': 'menuAt.set(null)' },
})
export class ChangeBar {
  readonly vaultId = input.required<string | null>();
  readonly path = input.required<string>();
  readonly unsaved = input(false);
  /** The proposals' bar stands in the head too, and this one makes room for it. */
  readonly beside = input(false);
  /** What a plugin's menus take of the head, in px. */
  readonly taken = input(0);

  private readonly changes = inject(ChangesService);
  private readonly i18n = inject(I18nService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly countButton = viewChild<ElementRef<HTMLButtonElement>>('count');

  private readonly width = signal(Number.POSITIVE_INFINITY);
  private readonly room = computed(() => this.width() - this.taken());
  protected readonly narrow = computed(() => this.room() < (this.beside() ? BOTH_PX : NARROW_PX));
  /** Beside the proposals: Result and Changes stay the longest, then only the ways out. */
  protected readonly arrows = computed(() => this.room() >= (this.beside() ? BOTH_PX : ARROWS_PX));
  protected readonly views = computed(() => !this.beside() || this.room() >= TIGHT_PX);
  /** The head has no room for the path beside the bar. */
  protected readonly alone = computed(() => this.room() < (this.beside() ? BOTH_PX : this.several() || this.unsaved() ? CROWDED_PX : NARROW_PX));
  protected readonly menuAt = signal<{ readonly x: number; readonly y: number } | null>(null);
  readonly note = computed(() => this.changes.of(this.path() === '' ? null : docKey(this.vaultId(), this.path())));
  protected readonly places = computed(() => this.note()?.shown()?.places ?? []);
  /** What the menu offers to start from; one entry alone needs no menu. */
  protected readonly bases = computed<readonly { readonly base: ChangeBase; readonly label: string }[]>(() => {
    const [note, open] = [this.note(), this.note()?.open() ?? null];
    return [
      ...(open === null ? [] : [{ base: 'last' as const, label: this.i18n.t('changes.bar.last', { time: this.last() }) }]),
      ...(open === null || open.first.id === open.last.id ? [] : [{ base: 'all' as const, label: this.i18n.t('changes.bar.all_since', { time: this.since() }) }]),
      ...(note?.offersVersion() === true ? [{ base: 'version' as const, label: this.i18n.t('changes.bar.since_version') }] : []),
    ];
  });
  protected readonly several = computed(() => this.bases().length > 1);
  protected readonly since = computed(() => this.timeOf(this.note()?.open()?.first.at));
  protected readonly last = computed(() => this.timeOf(this.note()?.open()?.last.at));
  protected readonly undoLabel = computed(() => {
    const base = this.note()?.base();
    if (base === 'version') {
      return this.i18n.t('changes.bar.undo_version');
    }
    return base === 'all' ? this.i18n.t('changes.bar.undo_all', { time: this.since() }) : this.i18n.t('changes.bar.undo');
  });
  /** The place the arrows went to last. */
  private current: string | null = null;

  constructor() {
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      const row = this.host.nativeElement.closest<HTMLElement>('.chrome');
      if (row === null || typeof ResizeObserver === 'undefined') {
        return;
      }
      const observer = new ResizeObserver(() => this.width.set(row.clientWidth));
      observer.observe(row);
      destroyRef.onDestroy(() => observer.disconnect());
    });
  }

  protected toggleMenu(): void {
    const rect = this.countButton()?.nativeElement.getBoundingClientRect();
    this.menuAt.update((at) => (at !== null || rect === undefined ? null : { x: Math.max(8, Math.min(rect.left, window.innerWidth - MENU_WIDTH - 8)), y: rect.bottom + 2 }));
  }

  protected choose(base: ChangeBase): void {
    this.note()?.choose(base);
    this.menuAt.set(null);
  }

  /** To the place before or after the last one, round at the ends; the first time from the top. */
  protected go(by: 1 | -1): void {
    const places = this.places();
    const editor = this.host.nativeElement.closest('app-editor')?.querySelector<HTMLElement>('.cm-editor');
    const view = editor === null || editor === undefined ? null : EditorView.findFromDOM(editor);
    if (view === null || places.length === 0) {
      return;
    }
    const at = places.findIndex((place) => place.id === this.current);
    const next = places[at < 0 ? (by === 1 ? 0 : places.length - 1) : (at + by + places.length) % places.length]!;
    this.current = next.id;
    scrollToPlace(view, next);
  }

  protected undo(): void {
    if (this.note()?.base() === 'version') {
      this.changes.backToVersion(this.note()!.at);
      return;
    }
    this.act((at, range) => this.changes.undo(at, range));
  }

  protected done(): void {
    if (this.note()?.base() === 'version') {
      void this.changes.finishVersion(this.note()!.at);
      return;
    }
    this.act((at, range) => this.changes.finish(at, range));
  }

  private act(run: (...args: Parameters<ChangesService['finish']>) => Promise<void>): void {
    const [vaultId, range] = [this.vaultId(), this.note()?.range() ?? null];
    if (vaultId !== null && range !== null) {
      void run({ vaultId, path: this.path() }, range);
    }
  }

  private timeOf(at: number | undefined): string {
    return at === undefined ? '' : this.i18n.formatTime(new Date(at));
  }
}
