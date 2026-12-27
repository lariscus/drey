import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterNextRender, computed, inject, input, signal } from '@angular/core';
import { EditorView } from '@codemirror/view';
import { ChangesService } from './changes.service';
import { scrollToPlace } from './scroll-to-place';
import { I18nPipe, I18nService } from '../i18n';
import { Icon } from '../icons/icon';
import { docKey } from '../services/open-doc';
import { ProposalsService } from '../comments';

/** Under this width of the note's head the path and *Reject all* go; the comments menu has it too. */
const NARROW_PX = 560;
/** Under this one the path goes while the bar of a change stands beside this one, and the arrows under the other. */
const BOTH_PX = 1100;
const TIGHT_PX = 640;

/** What waits for his word in this note, in the note's own head: how many, the way from one to the next, and all at once. */
@Component({
  selector: 'app-proposal-bar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [I18nPipe, Icon],
  templateUrl: './proposal-bar.html',
  styleUrl: './proposal-bar.css',
  host: { '[class.shown]': 'waiting() !== null', '[class.alone]': 'alone()' },
})
export class ProposalBar {
  readonly vaultId = input.required<string | null>();
  readonly path = input.required<string>();
  /** What a plugin's menus take of the head, in px. */
  readonly taken = input(0);

  private readonly proposals = inject(ProposalsService);
  private readonly changes = inject(ChangesService);
  private readonly i18n = inject(I18nService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  private readonly width = signal(Number.POSITIVE_INFINITY);
  private readonly room = computed(() => this.width() - this.taken());
  private readonly key = computed(() => (this.path() === '' ? null : docKey(this.vaultId(), this.path())));
  private readonly beside = computed(() => this.changes.of(this.key()) !== null);
  protected readonly waiting = computed(() => this.proposals.of(this.key()));
  /** The head has no room for the path beside the bar. */
  protected readonly alone = computed(() => this.room() < (this.beside() ? BOTH_PX : NARROW_PX));
  protected readonly rejects = computed(() => this.room() >= (this.beside() ? TIGHT_PX + 100 : NARROW_PX));
  protected readonly arrows = computed(() => !this.beside() || this.room() >= TIGHT_PX);
  protected readonly count = computed(() => {
    const { units, questions } = this.waiting() ?? { units: [], questions: [] };
    return [units.length > 0 || questions.length === 0 ? this.i18n.t('proposals.count', { count: units.length }) : null, questions.length > 0 ? this.i18n.t('proposals.questions', { count: questions.length }) : null]
      .filter((part) => part !== null)
      .join(', ');
  });
  protected readonly open = computed(() => this.waiting()?.units ?? []);
  /** What the arrows went to last. */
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

  /** To the one before or after the last, round at the ends; the first time from the top. */
  protected go(by: 1 | -1): void {
    const { units, questions } = this.waiting() ?? { units: [], questions: [] };
    const stops = [...units.map(({ id, places }) => ({ id, shown: places[0]!.shown })), ...questions.map(({ id, from, to }) => ({ id, shown: { from, to } }))].sort((a, b) => a.shown.from - b.shown.from);
    const editor = this.host.nativeElement.closest('app-editor')?.querySelector<HTMLElement>('.cm-editor');
    const view = editor === null || editor === undefined ? null : EditorView.findFromDOM(editor);
    if (view === null || stops.length === 0) {
      return;
    }
    const at = stops.findIndex(({ id }) => id === this.current);
    const next = stops[at < 0 ? (by === 1 ? 0 : stops.length - 1) : (at + by + stops.length) % stops.length]!;
    this.current = next.id;
    scrollToPlace(view, next);
  }

  protected acceptAll(): void {
    this.all((key, ids) => this.proposals.accept(key, ids));
  }

  protected rejectAll(): void {
    this.all((key, ids) => this.proposals.reject(key, ids));
  }

  private all(run: (key: string, ids: readonly string[]) => Promise<void>): void {
    const key = this.key();
    if (key !== null) {
      void run(key, this.open().map(({ id }) => id));
    }
  }
}
