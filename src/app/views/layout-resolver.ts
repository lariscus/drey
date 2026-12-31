import { Injectable } from '@angular/core';
import { DockService, FRAME_LAYOUT, WidgetRegistryService, presetDescription } from '../dock';
import { PaneService } from '../panes';
import { LogService } from '../services/log.service';
import { DocumentArea } from './document-area';
import { SavedLayouts, type SavedLayout } from './saved-layouts';
import { ViewLayoutValidator } from './view-layout.validator';
import type { ViewPresetLayout } from '../../../shared/plugin-api/renderer';
import type { FileOpener, LayoutSource, TabOpener, ViewLayoutDescription } from './view-layout';

/** A source as the resolver read it: the description a view is laid out from, what opens its tabs, and why it was refused. */
interface Resolved {
  readonly layout: ViewLayoutDescription;
  readonly opener?: TabOpener;
  readonly files?: FileOpener;
  readonly refused?: readonly string[];
  /** A plugin view's description, understood: its strips hold exactly the panels it names (req-745). */
  readonly exact?: boolean;
}

/**
 * The resolver (req-743): the one component
 * between the sources of a view's layout and the two services that hold
 * it. A view is laid out through here and nowhere else.
 *
 * - **Sources** (`LayoutSource`): the frame -- what Notes opens with, and
 *   every view without a description of its own; a plugin's preset (SDK
 *   1.39), read into the one description by its own contract -- a panel the
 *   registry does not know is skipped, a size is held at the least -- so it
 *   does not go through the validator; a description a plugin's view or a
 *   model hands in, validated whole; and the layout the owner saved
 *   (`SavedLayouts`, D-6), which *Revert view* goes back to.
 * - **The owner's resizes stay per view**: a view with a working layout of
 *   its own keeps it, whatever is declared -- a description lays a view out
 *   at its first showing and on *Reset layout*, never over his arrangement.
 * - **The clamp** is the clamp table's (`dock-clamp.ts`): a description's
 *   size is refused under its region's least; from there the stored size is
 *   the dock's to hold and the drawn one the fold rule's to give.
 * - **Compiled** into `DockService` (`layOut`, `resetTo`) and, with the
 *   document area's columns, into `PaneService` (`DocumentArea`).
 *
 * A refused description is not applied in part: the view is laid out as the
 * frame is, its tabs are not opened, and the refusal costs a log line.
 */
@Injectable({ providedIn: 'root' })
export class LayoutResolver {
  private readonly validator = new ViewLayoutValidator();
  constructor(
    private readonly dock: DockService,
    private readonly panes: PaneService,
    private readonly registry: WidgetRegistryService,
    private readonly documents: DocumentArea,
    private readonly store: SavedLayouts,
    private readonly log: LogService,
  ) {}

  /** The view the dock store names as the one that was showing: what a start reads before anything else is laid out (ADR-0089). */
  storedActiveView(): string {
    return this.dock.activeViewId();
  }

  /** What a preset says of itself when it is registered: whether it stands on the frame (`ViewPresetLayout.frame`), and which panels are its own. */
  declare(view: string, layout: ViewPresetLayout): void {
    this.dock.frameViews.declare(view, presetDescription(layout));
  }

  /**
   * Makes `view` the active one in the docks and the panes together. A
   * view without a working layout of its own is laid out from `source`
   * first; with none, or with its description refused, from the frame.
   */
  show(view: string, source: LayoutSource | null): void {
    // A view with a working layout of its own keeps it, whatever is declared.
    if (source !== null && !this.dock.hasView(view)) {
      const resolved = this.resolve(source);
      this.refused(view, resolved);
      this.confineTo(view, resolved);
      this.dock.layOut(view, resolved.layout);
    } else if (source !== null) {
      this.confine(view, source);
    }
    this.dock.switchView(view);
    this.panes.switchView(view);
  }

  /**
   * What the document area of the active view `view` shows first: the
   * columns and tabs of its description (`DocumentArea`), on every visit
   * the view does not hold -- as a preset's own tabs. Nothing for the frame
   * and for a refused description.
   */
  openDocuments(view: string, source: LayoutSource | null): void | Promise<void> {
    return this.open(view, this.resolve(source));
  }

  /**
   * A plugin view's strips hold exactly the panels its description names (req-745): the dock
   * keeps every other panel out of `view`, now and whenever it lays the view out or re-homes a panel. A
   * description it refuses confines nothing -- the view is laid out as the frame is, with the frame's panels.
   */
  confine(view: string, source: LayoutSource | null): void {
    this.confineTo(view, this.resolve(source));
  }

  /** Lets every panel back into `view`'s docks: its plugin view was disposed. */
  release(view: string): void {
    this.dock.confineView(view, null);
  }

  private confineTo(view: string, resolved: Resolved): void {
    if (resolved.exact !== true) {
      return;
    }
    const { left, right, bottom } = resolved.layout;
    this.dock.confineView(view, [...(left?.panels ?? []), ...(right?.panels ?? []), ...(bottom?.panels ?? [])]);
  }

  private open(view: string, resolved: Resolved): void | Promise<void> {
    const opener = resolved.opener === undefined ? {} : { opener: resolved.opener };
    const files = resolved.files === undefined ? {} : { files: resolved.files };
    return this.documents.show(view, resolved.layout.documents, { ...opener, ...files });
  }

  /** *View → Reset layout*: the active view `view` back to its description -- the frame's when it has none, or when it was refused. The working layout only: the saved one stays (D-6). */
  reset(view: string, source: LayoutSource | null): void {
    const resolved = this.resolve(source);
    this.refused(view, resolved);
    this.confineTo(view, resolved);
    this.dock.resetTo(resolved.layout);
    this.panes.resetRegions();
    void this.open(view, resolved);
  }

  /** Reads a source into the description a view is laid out from. Pure: a refusal is only reported here. */
  private resolve(source: LayoutSource | null): Resolved {
    if (source === null) {
      return { layout: FRAME_LAYOUT };
    }
    const opener = source.opener === undefined ? {} : { opener: source.opener };
    if (source.kind === 'preset') {
      // A preset keeps its SDK contract: a panel the registry does not know is skipped, a size held at the least.
      return { layout: presetDescription(source.layout), ...opener };
    }
    const verdict = this.validator.validate(source.layout, new Set(this.registry.allWidgetIds()));
    if (!verdict.ok) {
      return { layout: FRAME_LAYOUT, refused: verdict.reasons };
    }
    const files = source.files === undefined ? {} : { files: source.files };
    return { layout: verdict.layout, ...opener, ...files, ...(source.exact === true ? { exact: true } : {}) };
  }

  /** A refused description costs one log line; the resolver says what it did not understand and what the view gets instead. */
  private refused(view: string, resolved: Resolved): void {
    const reasons = resolved.refused;
    if (reasons === undefined) {
      return;
    }
    const more = reasons.length > 1 ? ` (and ${reasons.length - 1} more)` : '';
    this.log.record('warn', `view "${view}": its layout was refused -- ${reasons[0]}${more}; the view is laid out as the frame is`);
  }

  // --- the layouts the owner saved (D-6) -----------------------------------

  /** The layout `view` saved; undefined while it saved none. */
  saved(view: string): SavedLayout | undefined {
    return this.store.saved(view);
  }

  /** True while the working layout of `view` differs from the one it saved. */
  modified(view: string): boolean {
    return this.store.differs(view);
  }

  /** "Save view": the working layout of the active view becomes its saved one. */
  save(view: string): void {
    this.store.save(view);
  }

  /** The active view's layout, as it stands, is its saved one when it has none yet. */
  adopt(view: string): void {
    this.store.adopt(view);
  }

  /** "Revert view": the active view back to the layout it saved. `keep` is asked for every tab; one it refuses is dropped. */
  revert(view: string, keep: (path: string) => boolean): void {
    this.store.restore(view, keep);
  }

  /** "Save current layout as a view…": `view` starts as a copy of the active one, docks and panes alike. */
  copyActiveTo(view: string): void {
    this.dock.copyActiveTo(view);
    this.panes.cloneActiveViewTo(view);
  }

  /** Forgets every view that `gone` names: deleted while another workspace was open. */
  forgetGone(gone: (view: string) => boolean): void {
    for (const view of new Set([...this.dock.viewIds(), ...this.store.viewIds()])) {
      if (gone(view)) {
        this.forget(view);
      }
    }
  }

  /** Forgets a deleted view: its working layout in both services and the one it saved. */
  forget(view: string): void {
    this.dock.dropView(view);
    this.panes.dropView(view);
    this.store.forget(view);
  }
}
