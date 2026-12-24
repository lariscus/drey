import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { I18nPipe, I18nService } from '../i18n';
import { Icon } from '../icons/icon';
import { KeybindingService } from '../keybindings';
import { PagerService, type AreaPager } from '../panes';
// eslint-disable-next-line drey/module-barrel -- through the barrel this import closes a runtime ring (check-cycles)
import { PaneDropService } from '../panes/pane-drop.service';
import { PaneService } from '../panes';
import { DocKindRegistry } from '../plugin-host';
import { EditorService, type OpenDoc } from '../services/editor.service';
import { ViewService } from '../views';
import { WheelNotches, heldLeft, layoutBandBar, tabLeft, type BandBarLayout } from './band-geometry';
import { bandTabs, type BandTab } from './band-tabs';
import { pinnableTab, tabIconOf, type TabIcon } from './tab-face';
import { TabDragService } from './tab-drag.service';
import { TabMenu, tabMenuAt, type TabMenuAt } from './tab-menu';

/** While a dragged tab is held this near a cut, the strip moves a tab a step. */
const DRAG_EDGE_PX = 24;
const DRAG_STEP_MS = 350;

/**
 * The tab bar of one area, drawn as the band (req-766, boards *band-dark* /
 * *band-light*): the block of the tabs in view stands in the middle of the bar around the active entry (near an
 * end, the slot it holds there: the band stops at its ends, req-775), and the band lies under it. The **open card**
 * is the tab of the column he works in -- the active entry's only while he works in no column (one column, the
 * caret in a dock): on the content surface and merged into its column as in the single view, wherever its column
 * stands (D-193: the band does not move when he activates a side column). The neighbours in view are on the fill,
 * the rest quiet and cut at the bar's ends. The open card carries the outline in the muted accent from two columns
 * on: its three sides above, its column's frame below (req-796). `‹` at the left edge and `›` at the right
 * end pull the band one document and are dead at
 * the end they point to; the `+` and -- where two readable columns fit -- the count and the slider stand still
 * at the right end. The wheel scrolls the strip of tabs and nothing else, the open card held at the edge it
 * would leave by; a click on a tab pulls it to the middle (`TabDragService`'s click, `PaneService.activate`) --
 * a click on the open card pulls nothing -- and a drag moves it along the band. Where the strip was scrolled it
 * stays until the next pull, a click on the open card, or a new aperture.
 *
 * While areas share a row because the window is narrow, a mark on the first tab of each joined one says where it begins.
 *
 * All state is `PaneService`'s and `AreaPager`'s; the bar holds the wheel's scroll and its measurements.
 */
@Component({
  selector: 'app-band-bar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [I18nPipe, Icon, NgTemplateOutlet, TabMenu],
  templateUrl: './band-bar.html',
  styleUrls: ['./tab.css', './band-bar.css'],
  host: {
    // The drop hit-test of `TabDragService` reads a place on the band under this attribute.
    '[attr.data-tabstrip-band]': 'pager().id',
    '(wheel)': 'onWheel($event)',
    '[class.file-drop-target]': 'fileDropActive()',
    '(dragover)': 'onFileDragOver($event)',
    '(dragleave)': 'onFileDragLeave($event)',
    '(drop)': 'onFileDrop($event)',
  },
})
export class BandBar {
  private readonly window = inject(PagerService);
  /** The area it belongs to; absent: the current one. */
  readonly area = input<AreaPager>();
  protected readonly pager = computed(() => this.area() ?? this.window.current());
  protected readonly panes = inject(PaneService);
  protected readonly editor = inject(EditorService);
  protected readonly tabDrag = inject(TabDragService);
  private readonly paneDrop = inject(PaneDropService);
  private readonly keys = inject(KeybindingService);
  private readonly views = inject(ViewService);
  private readonly docKinds = inject(DocKindRegistry);
  private readonly i18n = inject(I18nService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private readonly controls = viewChild.required<ElementRef<HTMLElement>>('controls');

  private readonly barPx = signal(0);
  private readonly controlsPx = signal(0);
  /** Tabs the wheel moved the strip by; 0 at rest. */
  private readonly scroll = signal(0);
  private readonly notches = new WheelNotches();
  private dragTimer: ReturnType<typeof setInterval> | null = null;
  private dragDir: -1 | 0 | 1 = 0;

  protected readonly menu = signal<TabMenuAt | null>(null);
  /** Favicon URLs that 404'd -- those tabs fall back to the kind's glyph. */
  private readonly brokenFavicons = signal<ReadonlySet<string>>(new Set());

  /** The band's documents in order, each with its state. The band's lone empty pane draws no tab. */
  protected readonly tabs = computed<readonly BandTab[]>(() =>
    bandTabs({
      band: this.pager().band(),
      pathOf: (paneId) => this.panes.pane(paneId)?.active ?? null,
      docFor: (path) => this.editor.docFor(path) ?? undefined,
      shown: this.pager().slots(),
      active: this.pager().activeIndex(),
      frame: this.pager().frameKey(),
      joinedAt: this.pager().joinedAt(),
    }),
  );

  /** Where everything stands: the strip under the fixed block, held to the wheel's scroll. The block is centred on the active entry, which the open card need not be (D-193). */
  protected readonly layout = computed<BandBarLayout>(() =>
    layoutBandBar({
      barPx: this.barPx(),
      controlsPx: this.controlsPx(),
      tabs: this.tabs().length,
      active: this.pager().activeIndex(),
      count: this.pager().count(),
      scroll: this.scroll(),
    }),
  );

  /**
   * The open card, drawn over the strip outside its fading mask so no cut touches it (req-775): at its place, held
   * inside the strip, at the edge the wheel carried it past. Its copy in the strip keeps the place, unseen.
   */
  protected readonly openTab = computed<BandTab | null>(() => this.tabs().find((t) => t.open) ?? null);

  /** Where the open card stands: its place, held inside the strip so nothing of it is cut. */
  protected openLeft(tab: BandTab, l: BandBarLayout): number {
    return heldLeft(l, tab.index);
  }

  /** The wheel carried the open card's place past an edge: it is held inside the strip, not where it belongs. */
  protected openHeld(tab: BandTab, l: BandBarLayout): boolean {
    return this.openLeft(tab, l) !== tabLeft(l, tab.index);
  }

  /** The + button's title: the label, and the New note chord when one is bound. */
  protected readonly newNoteTitle = computed(() => {
    const shortcut = this.keys.hint('note.new');
    return shortcut === '' ? this.i18n.t('tab.new_note') : this.i18n.t('tab.new_note_shortcut', { shortcut });
  });

  /** The slider's thumb as a share of the track. */
  protected readonly sliderRatio = computed(() => {
    const max = this.pager().maxColumns();
    return max <= 1 ? '100%' : ((this.pager().count() - 1) / (max - 1)) * 100 + '%';
  });

  constructor() {
    // The strip lies back in the middle at every pull and whenever the aperture is laid anew (§ 10.2).
    effect(() => {
      this.pager().activeId();
      this.pager().count();
      this.barPx();
      untracked(() => {
        this.scroll.set(0);
        this.notches.reset();
      });
    });
    // A dragged tab held at a cut pulls the strip along, a tab a step (§ 10.4).
    effect(() => {
      const dir = this.dragEdge();
      untracked(() => this.holdAtCut(dir));
    });
    const destroyRef = inject(DestroyRef);
    destroyRef.onDestroy(() => this.holdAtCut(0));
    afterNextRender(() => {
      const bar = this.host.nativeElement;
      const controls = this.controls().nativeElement;
      const measure = (): void => {
        this.barPx.set(bar.clientWidth);
        this.controlsPx.set(controls.offsetWidth);
      };
      measure();
      if (typeof ResizeObserver === 'undefined') {
        return;
      }
      const observer = new ResizeObserver(measure);
      observer.observe(bar);
      observer.observe(controls);
      destroyRef.onDestroy(() => observer.disconnect());
    });
  }

  protected tabIcon(doc: OpenDoc): TabIcon | null {
    return tabIconOf(doc, this.docKinds);
  }

  protected faviconOk(url: string | null | undefined): url is string {
    return !!url && !this.brokenFavicons().has(url);
  }

  protected onFaviconError(url: string): void {
    this.brokenFavicons.update((set) => new Set(set).add(url));
  }

  protected pinnable(path: string): boolean {
    return pinnableTab(this.editor, path);
  }

  /** The wheel over the bar scrolls the strip a tab a notch, only as far as tabs are cut; nothing shown changes. */
  protected onWheel(event: WheelEvent): void {
    const notches = this.notches.take(event);
    if (notches === 0) {
      return;
    }
    event.preventDefault();
    const l = this.layout();
    this.scroll.set(Math.max(l.scrollMin, Math.min(l.scrollMax, l.scroll + notches)));
  }

  /**
   * A press on a tab: a click until the pointer clears the drag threshold (then the drag moves it along the band).
   * A plain click pulls the document to the middle -- except on the open card: it is the one he works in, there is
   * nothing to pull, and the click only lays the strip back in the middle (as on any active tab).
   */
  protected onTabMouseDown(event: MouseEvent, tab: BandTab): void {
    if ((event.target as HTMLElement | null)?.closest('.close, .pin-btn')) {
      return;
    }
    this.tabDrag.beginPress(tab.paneId, tab.path, tab.doc.name, tab.dirty, event, tab.open ? this.layStripBack : undefined);
  }

  private readonly layStripBack = (): void => {
    this.scroll.set(0);
  };

  /** The middle button closes a document, as on a tab of the docked strip. */
  protected onAuxClick(event: MouseEvent, tab: BandTab): void {
    if (event.button === 1) {
      event.preventDefault();
      void this.editor.closeTab(tab.path);
    }
  }

  protected onClose(event: MouseEvent, path: string): void {
    event.stopPropagation();
    void this.editor.closeTab(path);
  }

  protected onUnpin(event: MouseEvent, path: string): void {
    event.stopPropagation();
    this.editor.togglePin(path);
  }

  protected isDragging(path: string): boolean {
    return this.tabDrag.dragging()?.path === path;
  }

  /** The drop line before the tab at band index `index`, or after the last (`index` past the end). */
  protected dropAt(index: number): boolean {
    const t = this.tabDrag.dropTarget();
    return !!t && t.kind === 'band' && t.paneId === this.pager().id && t.index === index;
  }

  protected readonly dropAtEnd = computed(() => {
    const t = this.tabDrag.dropTarget();
    const last = this.tabs().at(-1);
    return !!t && t.kind === 'band' && t.paneId === this.pager().id && last !== undefined && t.index > last.index;
  });

  /** The + (req-626): New note in this area -- the caret into its middle first, since a new tab lands there. */
  protected newNote(): void {
    this.panes.focus(this.pager().activeId());
    this.keys.run('note.new');
  }

  protected onSlide(event: Event): void {
    this.pager().setColumns(Number((event.target as HTMLInputElement).value));
  }

  /** A file is dragged over the bar (D-305): it opens here as a tab, so the bar shows the wash a pane shows. */
  protected readonly fileDropActive = signal(false);

  protected onFileDragOver(event: DragEvent): void {
    if (!this.paneDrop.canOpen(event.dataTransfer)) {
      return;
    }
    event.preventDefault(); // required for `drop` to fire here instead of navigating
    this.fileDropActive.set(true);
  }

  protected onFileDragLeave(event: DragEvent): void {
    if (event.relatedTarget instanceof Node && this.host.nativeElement.contains(event.relatedTarget)) {
      return;
    }
    this.fileDropActive.set(false);
  }

  protected onFileDrop(event: DragEvent): void {
    this.fileDropActive.set(false);
    if (!this.paneDrop.canOpen(event.dataTransfer)) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    void this.paneDrop.openOnBand(event.dataTransfer, this.pager().activeId());
  }

  protected openMenu(event: MouseEvent, tab: BandTab): void {
    event.preventDefault();
    event.stopPropagation();
    this.menu.set(tabMenuAt(event, tab.path, tab.paneId, this.views.views().length));
  }

  protected closeMenu(): void {
    this.menu.set(null);
  }

  /** Which cut a dragged tab is held at: -1 the left, 1 the right, 0 none. */
  private readonly dragEdge = computed<-1 | 0 | 1>(() => {
    const at = this.tabDrag.pointer();
    if (at === null) {
      return 0;
    }
    const box = this.host.nativeElement.getBoundingClientRect();
    if (at.y < box.top || at.y > box.bottom) {
      return 0;
    }
    const l = this.layout();
    const x = at.x - box.left;
    if (l.cutLeft && x < l.trackLeft + DRAG_EDGE_PX) {
      return -1;
    }
    if (l.cutRight && x > l.trackLeft + l.trackPx - DRAG_EDGE_PX) {
      return 1;
    }
    return 0;
  });

  private holdAtCut(dir: -1 | 0 | 1): void {
    if (dir === this.dragDir) {
      return;
    }
    this.dragDir = dir;
    if (this.dragTimer !== null) {
      clearInterval(this.dragTimer);
      this.dragTimer = null;
    }
    if (dir === 0) {
      return;
    }
    const step = (): void => {
      const l = this.layout();
      this.scroll.set(Math.max(l.scrollMin, Math.min(l.scrollMax, l.scroll + dir)));
      afterNextRender(() => this.tabDrag.refresh(), { injector: this.injector });
    };
    step();
    this.dragTimer = setInterval(step, DRAG_STEP_MS);
  }
}
