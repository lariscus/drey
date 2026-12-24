import { DestroyRef, Injectable, inject } from '@angular/core';
import { modalOpen } from '@cards/modal-focus';
import { DockService, type DockSide } from '../dock';
import { PaneService } from '../panes';
import { OverlayGuardService } from '../services/overlay-guard.service';
import { ZenService } from '../services/zen.service';
import { ViewService } from '../views';
import { focusArea, isShown } from './area-focus';
import { roundOf, stepFrom, type Area, type RoundDock } from './round';

/** Panels used through their field. */
const FIELD_FIRST_PANELS: ReadonlySet<string> = new Set(['find']);

const AREA_ROOTS = 'app-panel-frame, app-pane-leaf, app-view-space';

/** `F6` / `Shift+F6` round the open areas of the window. Nothing is opened, moved or scrolled. */
@Injectable({ providedIn: 'root' })
export class FocusRoundService {
  private readonly dock = inject(DockService);
  private readonly panes = inject(PaneService);
  private readonly views = inject(ViewService);
  private readonly zen = inject(ZenService);
  private readonly overlays = inject(OverlayGuardService);
  /** What had the keys last, per area element. */
  private readonly last = new WeakMap<Element, HTMLElement>();

  constructor() {
    const remember = (event: FocusEvent): void => {
      const target = event.target;
      if (target instanceof HTMLElement && target.closest('.head') === null) {
        const root = target.closest(AREA_ROOTS);
        if (root !== null) {
          this.last.set(root, target);
        }
      }
    };
    document.addEventListener('focusin', remember, true);
    inject(DestroyRef).onDestroy(() => document.removeEventListener('focusin', remember, true));
  }

  /** An open dialog or menu keeps its keys. */
  step(direction: 1 | -1): void {
    if (modalOpen() || this.overlays.suppressed()) {
      return;
    }
    const round = this.areas()
      .map((area) => ({ area, root: this.rootOf(area) }))
      .filter((entry): entry is { area: Area; root: HTMLElement } => entry.root !== null && isShown(entry.root));
    const active = document.activeElement;
    const current = round.findIndex((entry) => entry.root.contains(active));
    const next = round[stepFrom(round.length, current, direction)];
    if (next === undefined) {
      return;
    }
    const { area, root } = next;
    if (area.kind === 'pane') {
      this.panes.focus(area.id);
    }
    focusArea({
      root,
      body: root.querySelector<HTMLElement>(':scope > .body-wrap') ?? root,
      last: this.last.get(root) ?? null,
      fieldFirst: area.kind === 'panel' && FIELD_FIRST_PANELS.has(area.id),
    });
    this.dock.activateAt(document.activeElement);
  }

  private areas(): Area[] {
    return roundOf({
      wholeSpace: this.views.wholeSpace(),
      columns: this.panes.paneIds().filter((id) => this.panes.inView(id)),
      left: this.dockFacts('left'),
      bottom: this.dockFacts('bottom'),
      right: this.dockFacts('right'),
    });
  }

  private dockFacts(side: DockSide): RoundDock {
    return {
      folded: this.zen.active() || this.dock.sideFolded(side),
      band: this.panes.dockPane(side),
      panels: this.dock.idsFor(side).map((id) => ({ id, closed: this.dock.closed(id), folded: this.dock.collapsed(id) })),
    };
  }

  private rootOf(area: Area): HTMLElement | null {
    if (area.kind === 'space') {
      return document.querySelector<HTMLElement>('app-view-space');
    }
    const selector = area.kind === 'panel' ? 'app-panel-frame[data-panel-id' : 'app-pane-leaf[data-pane-id';
    return document.querySelector<HTMLElement>(`${selector}="${CSS.escape(area.id)}"]`);
  }
}
