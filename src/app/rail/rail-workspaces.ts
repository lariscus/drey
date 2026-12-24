import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import type { WorkspaceView } from '../../../shared/ipc-api';
import { I18nPipe, I18nService } from '../i18n';
import { Icon } from '../icons/icon';
import { WorkspaceMark, WorkspaceService, WorkspaceStatesService, WorkspaceTile, markOf, type WorkspaceMarkKind } from '../workspace';
import { RAIL_ITEM_PITCH } from './rail-layout';
import { clampFirst, revealTile, wheelSteps } from './rail-workspaces-layout';

/** Where the list stood: a switch starts the window over, and the tiles stay where they were. */
const FIRST_KEY = 'drey.rail.workspaces';

/**
 * Every workspace as a tile in the rail (ADR-0149): the open one filled, in a ring; a mark where a plugin reports that
 * something runs or waits. A click switches. With fewer places than workspaces the list scrolls by whole tiles, with
 * the wheel, its arrows or the focus; the arrows' room is there either way, and an arrow carries the mark of what it
 * hides.
 */
@Component({
  selector: 'app-rail-workspaces',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon, I18nPipe, WorkspaceMark, WorkspaceTile],
  templateUrl: './rail-workspaces.html',
  styleUrl: './rail-workspaces.css',
})
export class RailWorkspaces {
  protected readonly ws = inject(WorkspaceService);
  protected readonly states = inject(WorkspaceStatesService);
  private readonly i18n = inject(I18nService);

  /** How many tiles the rail has room for. */
  readonly visible = input.required<number>();

  private readonly wanted = signal(storedFirst());
  protected readonly first = computed(() => clampFirst(this.wanted(), this.ws.workspaces().length, this.visible()));
  protected readonly scrolls = computed(() => this.visible() < this.ws.workspaces().length);
  protected readonly atEnd = computed(() => this.first() + this.visible() >= this.ws.workspaces().length);
  protected readonly height = computed(() => this.visible() * RAIL_ITEM_PITCH - 4);
  protected readonly offset = computed(() => this.first() * RAIL_ITEM_PITCH);
  protected readonly above = computed(() => this.markIn(this.ws.workspaces().slice(0, this.first())));
  protected readonly below = computed(() => this.markIn(this.ws.workspaces().slice(this.first() + this.visible())));
  private rest = 0;

  constructor() {
    // The open workspace is in view at the start and whenever the room changes; scrolling away from it is the owner's.
    effect(() => {
      const at = this.ws.workspaces().findIndex((view) => view.active);
      const visible = this.visible();
      untracked(() => at >= 0 && this.moveTo(revealTile(at, this.first(), visible)));
    });
  }

  protected mark(view: WorkspaceView): WorkspaceMarkKind | null {
    return markOf(this.states.of(view.id));
  }

  /** The name; for a greyed tile why it is greyed, in the words of the switcher in Files. */
  protected title(view: WorkspaceView): string {
    return view.exists ? view.name : this.i18n.t('workspace.switcher.missing', { name: view.name, path: view.mainFolder });
  }

  /** The tooltip, then what is going on there: what a screen reader says of the tile. */
  protected label(view: WorkspaceView): string {
    return [this.title(view), this.states.line(view.id, 'waiting'), this.states.line(view.id, 'running')].filter((part) => part !== null).join(', ');
  }

  protected scrollBy(tiles: number): void {
    this.moveTo(clampFirst(this.first() + tiles, this.ws.workspaces().length, this.visible()));
  }

  protected onWheel(event: WheelEvent): void {
    if (!this.scrolls() || event.ctrlKey) {
      return;
    }
    event.preventDefault();
    const { tiles, rest } = wheelSteps(event.deltaY, this.rest);
    this.rest = rest;
    this.scrollBy(tiles);
  }

  /** The keyboard walks onto a tile that is out of view. */
  protected reveal(at: number): void {
    this.moveTo(revealTile(at, this.first(), this.visible()));
  }

  /** The browser scrolled the list itself, to show what got the focus: whole tiles again. */
  protected settle(view: HTMLElement): void {
    if (view.scrollTop !== this.offset()) {
      view.scrollTop = this.offset();
    }
  }

  private moveTo(first: number): void {
    this.wanted.set(first);
    try {
      sessionStorage.setItem(FIRST_KEY, String(first));
    } catch {
      // Only where the list stands after a switch hangs on it.
    }
  }

  /** What waits stands before what runs, over all of them. */
  private markIn(hidden: readonly WorkspaceView[]): WorkspaceMarkKind | null {
    const marks = hidden.map((view) => this.mark(view));
    return marks.includes('waiting') ? 'waiting' : marks.includes('running') ? 'running' : null;
  }
}

function storedFirst(): number {
  try {
    const first = Number(sessionStorage.getItem(FIRST_KEY));
    return Number.isInteger(first) && first > 0 ? first : 0;
  } catch {
    return 0;
  }
}
