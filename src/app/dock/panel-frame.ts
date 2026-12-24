import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  OnInit,
  computed,
  effect,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { I18nPipe } from '../i18n';
import { Icon } from '../icons/icon';
import { WorkspaceSwitcher } from '../workspace';
import { OverlayGuardDirective } from '../services/overlay-guard.directive';
import { MenuFitDirective } from './menu-fit';
import { DockService, DockSide, PanelId } from './dock.service';
import { mountHeaderPart } from './header-mount';
import { PanelTabService } from './panel-tab.service';
import { PanelHeaderActionsStore, headerTitleOf } from './panel-header-actions';
import { WidgetRegistryService } from './widget-registry.service';

/**
 * The chrome every open dock panel shares (board 9a): a header (a fold
 * chevron + the title + an optional status value + the panel's controls,
 * which show on header hover, keyboard focus or while the panel is active), then the panel body (`<ng-content>`).
 *
 * The body scrolls, except for the assistant panel, which fills the frame
 * and scrolls internally (its own header + composer stay put). A closed
 * panel keeps its frame mounted but undisplayed (`Dock` sets `.closed`), so
 * its state survives; it is reopened from the dock's icon strip.
 *
 * The chevron folds the panel to its header (its strip icon stays on). A
 * drag on the header moves the panel between docks, a right-click opens the
 * menu that moves or closes it; the strip icon opens and closes it.
 */
@Component({
  selector: 'app-panel-frame',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [I18nPipe, Icon, NgTemplateOutlet, OverlayGuardDirective, MenuFitDirective, WorkspaceSwitcher],
  templateUrl: './panel-frame.html',
  styleUrl: './panel-frame.css',
  host: {
    '[class.dragging]': 'isDragging()',
    '[class.active]': 'isActive()',
    '[attr.data-panel-id]': 'panelId()',
  },
})
export class PanelFrame implements OnInit {
  private readonly dock = inject(DockService);
  private readonly headerActionsStore = inject(PanelHeaderActionsStore);
  private readonly registry = inject(WidgetRegistryService);
  private readonly panelTabs = inject(PanelTabService);
  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  readonly panelId = input.required<PanelId>();
  readonly status = input<string | null>(null);

  /** The header's right-click menu, while open. */
  protected readonly menu = signal<{ readonly x: number; readonly y: number } | null>(null);
  protected readonly collapsed = computed(() => this.dock.collapsed(this.panelId()));
  /** The docks this panel can move to. */
  protected readonly moveTargets = computed<DockSide[]>(() =>
    (['left', 'right', 'bottom'] as const).filter((side) => side !== this.dock.sideOf(this.panelId())),
  );

  /** D-190: the menu's label per dock, each key written out, so the catalog audit sees it read. */
  protected readonly moveLabel: Readonly<Record<DockSide, string>> = {
    left: 'dock.panel.move_left',
    right: 'dock.panel.move_right',
    bottom: 'dock.panel.move_bottom',
  };

  protected readonly title = computed(() => this.registry.titleOf(this.panelId()));
  /** The panel can stand on the band as a tab (req-853, SDK 1.151): the menu offers *Open as a tab*. */
  protected readonly canOpenAsTab = computed(() => this.panelTabs.canOpenAsTab(this.panelId()));
  /** While the panel stands as a tab its header parts are the tab's (req-853): this undisplayed frame holds none. */
  private readonly onBand = computed(() => this.dock.onBand(this.panelId()));
  /** The panel's own entries at the top of the header menu (req-605). */
  protected readonly panelEntries = computed(() => this.registry.headerMenuOf(this.panelId()));
  /** The panel's drop handling on its header, if it has one (req-772). */
  protected readonly headerDrop = computed(() => this.registry.headerDropOf(this.panelId()));
  /** The panel's own control row, moved into this header (req-7); null if it has none. */
  protected readonly headerActions = computed(() =>
    this.headerActionsStore.get(this.panelId()),
  );
  /** The title a core panel draws itself (`headerTitleOf`); null: the title is text. */
  protected readonly headerTitle = computed(() => this.headerActionsStore.get(headerTitleOf(this.panelId())));
  /**
   * True while the panel's own header content stands in for the title
   * (`WidgetDescriptor.headerReplacesTitle`, the calendar) -- once the
   * content template has registered.
   */
  protected readonly titleReplaced = computed(
    () =>
      this.headerActions() !== null &&
      (this.registry.descriptor(this.panelId())?.headerReplacesTitle ?? false),
  );
  /**
   * Panels whose body fills the frame (a flex column) instead of
   * scrolling: the assistant (own header + composer stay put) and the
   * "Add entry" drawer (its text field grows with the panel).
   */
  protected readonly flush = computed(
    () => this.registry.descriptor(this.panelId())?.flush ?? false,
  );
  /** Plugin widgets bring their header controls as a DOM mount (ADR-0044). */
  protected readonly headerActionsMount = computed(() =>
    this.onBand() ? undefined : this.registry.descriptor(this.panelId())?.headerActionsMount,
  );
  private readonly pluginActionsView = viewChild<ElementRef<HTMLDivElement>>('pluginActions');
  /** A plugin widget that draws its own title into the slot (SDK 1.54). */
  protected readonly headerTitleMount = computed(() =>
    this.onBand() ? undefined : this.registry.descriptor(this.panelId())?.headerTitleMount,
  );
  /** The header names the open workspace with its switcher (SDK 1.226); while the panel is a tab, the tab's header does. */
  protected readonly switcher = computed(() => !this.onBand() && this.registry.descriptor(this.panelId())?.workspaceSwitcher === true);
  private readonly pluginTitleView = viewChild<ElementRef<HTMLSpanElement>>('pluginTitle');
  protected readonly isDragging = computed(() => this.dock.dragging() === this.panelId());
  /** True while this is the panel the user last interacted with: its header controls show. */
  protected readonly isActive = computed(() => this.dock.activePanel() === this.panelId());

  constructor() {
    inject(DestroyRef).onDestroy(() => this.dock.unregisterPanelEl(this.panelId(), this.el));
    // The plugin's own title (SDK 1.54), mounted like the header controls.
    effect((onCleanup) => {
      const mount = this.headerTitleMount();
      const host = this.pluginTitleView()?.nativeElement ?? null;
      if (mount === undefined || host === null) {
        return;
      }
      onCleanup(
        mountHeaderPart(mount, host, (error) => console.error(`panel "${this.panelId()}" header title mount failed:`, error)),
      );
    });
    // Mount a plugin widget's header controls once their container exists.
    // Reading the signal-based `viewChild` INSIDE the effect tracks it: the
    // effect (re-)runs when the panel id changes or the container is
    // re-created; `onCleanup` disposes the previous mount so listeners
    // never pile up.
    effect((onCleanup) => {
      const mount = this.headerActionsMount();
      const host = this.pluginActionsView()?.nativeElement ?? null;
      if (mount === undefined || host === null) {
        return;
      }
      onCleanup(
        mountHeaderPart(mount, host, (error) => console.error(`panel "${this.panelId()}" header actions mount failed:`, error)),
      );
    });
  }

  /** A press on a button or an open menu inside the panel's own title stays a click; any other press drags the panel. */
  protected onTitleSlotPress(event: MouseEvent): void {
    if ((event.target as HTMLElement | null)?.closest('button, .ctx-menu, .ctx-backdrop') != null) {
      event.stopPropagation();
    }
  }

  ngOnInit(): void {
    this.dock.registerPanelEl(this.panelId(), this.el);
  }

  protected onHeaderPress(event: MouseEvent): void {
    this.dock.beginHeaderPress(this.panelId(), this.title(), event);
  }

  /**
   * A press inside the header controls must not start the drag gesture. A title-replacing row spans the whole header, so there the
   * controls stop their own presses and the gaps between them still reach
   * the header.
   */
  protected onActionsPress(event: Event): void {
    if (!this.titleReplaced()) {
      event.stopPropagation();
    }
  }

  protected toggleCollapsed(): void {
    this.dock.toggleCollapsed(this.panelId());
  }

  protected openMenu(event: MouseEvent): void {
    event.preventDefault();
    if ((event.target as HTMLElement | null)?.closest('.ctx-menu, .ctx-backdrop') != null) {
      return; // a menu of the panel's own title
    }
    this.menu.set({
      x: event.clientX,
      y: event.clientY,
    });
  }

  protected closeMenu(): void {
    this.menu.set(null);
  }

  protected runEntry(run: () => void): void {
    this.closeMenu();
    run();
  }

  protected moveTo(side: DockSide): void {
    this.closeMenu();
    this.dock.moveToDock(this.panelId(), side);
  }

  /** *Open as a tab* (req-853): the panel leaves its dock and stands on the band as a column. */
  protected openAsTab(): void {
    this.closeMenu();
    this.panelTabs.openAsTab(this.panelId());
  }

  protected closePanel(): void {
    this.closeMenu();
    this.dock.toggle(this.panelId());
  }
}
