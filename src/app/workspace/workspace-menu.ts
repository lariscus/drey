import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterNextRender, computed, inject, input, output, signal } from '@angular/core';
import type { WorkspaceView } from '../../../shared/ipc-api';
import { Icon } from '../icons/icon';
import { I18nPipe } from '../i18n';
import { OverlayGuardDirective } from '../services/overlay-guard.directive';
import { WorkspaceMark } from './workspace-mark';
import { WorkspaceStatesService, markOf } from './workspace-states.service';
import { WorkspaceTile } from './workspace-tile';
import { WorkspaceService } from './workspace.service';

/** Where the menu stands, in the window: its top left corner. */
export interface WorkspaceMenuPlace {
  readonly x: number;
  readonly y: number;
}

const WINDOW_GAP = 8;

/**
 * The list of the workspaces (ADR-0149): each with its sign, the first line of what it is for and its mark, a check
 * on the open one, then *New workspace…* and *Manage workspaces…*. A row switches. Arrow keys walk it.
 */
@Component({
  selector: 'app-workspace-menu',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon, I18nPipe, OverlayGuardDirective, WorkspaceMark, WorkspaceTile],
  templateUrl: './workspace-menu.html',
  styleUrl: './workspace-menu.css',
})
export class WorkspaceMenu {
  protected readonly ws = inject(WorkspaceService);
  private readonly states = inject(WorkspaceStatesService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  readonly place = input.required<WorkspaceMenuPlace>();
  /** Closed; `byKey`: with Escape or Tab, so the focus goes back to the button. */
  readonly closed = output<{ readonly byKey: boolean }>();

  /** How far it goes up so that its last row stays in the window. */
  private readonly raised = signal(0);
  protected readonly top = computed(() => this.place().y - this.raised());
  /** How far it goes to the left so that it stays in the window, from a button near the right edge. */
  private readonly shifted = signal(0);
  protected readonly left = computed(() => this.place().x - this.shifted());

  constructor() {
    const onKey = (event: KeyboardEvent): void => this.onKey(event);
    document.addEventListener('keydown', onKey);
    inject(DestroyRef).onDestroy(() => document.removeEventListener('keydown', onKey));
    afterNextRender(() => {
      const { bottom, right } = this.host.querySelector('.ws-menu')?.getBoundingClientRect() ?? { bottom: 0, right: 0 };
      this.raised.set(Math.max(0, bottom + WINDOW_GAP - window.innerHeight));
      this.shifted.set(Math.max(0, right + WINDOW_GAP - window.innerWidth));
      this.host.querySelector<HTMLElement>('.ws-row.current, .ws-row')?.focus({ preventScroll: true });
    });
  }

  protected mark(view: WorkspaceView) {
    return markOf(this.states.of(view.id));
  }

  protected pick(view: WorkspaceView): void {
    this.close();
    void this.ws.switchTo(view.id);
  }

  protected create(): void {
    this.close();
    this.ws.creating.set(true);
  }

  protected manage(): void {
    this.close();
    this.ws.managing.set(true);
  }

  /** The first line of what the workspace is for, the second line of a row (req-508b); '' when there is none. */
  protected firstLine(text: string): string {
    return text.split(/[\r\n]+/).map((line) => line.trim()).find((line) => line !== '') ?? '';
  }

  protected close(byKey = false): void {
    this.closed.emit({ byKey });
  }

  private onKey(event: KeyboardEvent): void {
    if (event.key === 'Escape' || event.key === 'Tab') {
      event.preventDefault();
      this.close(true);
      return;
    }
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (step === 0) {
      return;
    }
    event.preventDefault();
    const rows = [...this.host.querySelectorAll<HTMLButtonElement>('.ctx-menu button')];
    const at = rows.indexOf(document.activeElement as HTMLButtonElement);
    rows[(at + step + rows.length) % rows.length]?.focus();
  }
}
