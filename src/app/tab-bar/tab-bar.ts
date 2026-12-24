import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { EditorService, type OpenDoc } from '../services/editor.service';
import { DocKindRegistry } from '../plugin-host';
import { KeybindingService } from '../keybindings';
import { PaneService } from '../panes';
import { TabDragService } from './tab-drag.service';
import { I18nPipe, I18nService } from '../i18n';
import { Icon } from '../icons/icon';
import { ScrollStrip } from '../scroll-strip';
import { ViewService } from '../views';
import { TabMenu, tabMenuAt, type TabMenuAt } from './tab-menu';
import { pinnableTab, tabIconOf, type TabIcon } from './tab-face';

/**
 * The row of tabs of a docked editor (ADR-0037) -- pure view over `PaneService.pane(paneId)` for
 * membership/order/active, `EditorService` for each tab's name/dirty state and to close it. The document
 * area's bar is the band (`BandBar`, req-766); a docked editor keeps this strip. A plain press activates the
 * tab within this pane, the X closes (a dirty tab confirms first, in the service), right-click opens the tab
 * menu (`TabMenu`). The "+" after the last tab (req-626) runs New note with this pane focused.
 *
 * Drag-and-drop is owned by `TabDragService`: this component only reports the `mousedown` and
 * renders the drop-line from the service's `dropTarget` signal.
 */
@Component({
  selector: 'app-tab-bar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [I18nPipe, Icon, ScrollStrip, TabMenu],
  templateUrl: './tab-bar.html',
  styleUrls: ['./tab.css', './tab-bar.css'],
  host: {
    // Marks this element as a tab strip for `TabDragService`'s drop hit-test -- distinct from `PaneLeaf`'s
    // `data-pane-id` (a body drop), and not tag-name-dependent (the test host renders as a plain div).
    '[attr.data-tabstrip-pane]': 'paneId()',
  },
})
export class TabBar {
  protected readonly editor = inject(EditorService);
  protected readonly panes = inject(PaneService);
  protected readonly tabDrag = inject(TabDragService);
  protected readonly keys = inject(KeybindingService);
  private readonly views = inject(ViewService);
  private readonly docKinds = inject(DocKindRegistry);
  private readonly i18n = inject(I18nService);

  readonly paneId = input.required<string>();

  protected readonly menu = signal<TabMenuAt | null>(null);

  protected tabIcon(doc: OpenDoc): TabIcon | null {
    return tabIconOf(doc, this.docKinds);
  }

  /** Favicon URLs that 404'd -- those tabs fall back to the globe glyph. */
  private readonly brokenFavicons = signal<ReadonlySet<string>>(new Set());

  protected faviconOk(url: string | null | undefined): url is string {
    return !!url && !this.brokenFavicons().has(url);
  }

  /** The + button's title: the label, and the New note chord when one is bound. */
  protected readonly newNoteTitle = computed(() => {
    const shortcut = this.keys.hint('note.new');
    return shortcut === '' ? this.i18n.t('tab.new_note') : this.i18n.t('tab.new_note_shortcut', { shortcut });
  });

  /** The + (req-626): the New note command, in THIS pane -- focused first, since a new tab lands in the focused pane. */
  protected newNote(): void {
    this.panes.focus(this.paneId());
    this.keys.run('note.new');
  }

  protected onClose(event: MouseEvent, path: string): void {
    event.stopPropagation();
    void this.editor.closeTab(path);
  }

  /** A browser tab's favicon failed to load -- fall back to the globe glyph. */
  protected onFaviconError(url: string): void {
    this.brokenFavicons.update((set) => new Set(set).add(url));
  }

  /** Left-button press on a tab: a plain click until the pointer clears the drag threshold. */
  protected onTabMouseDown(event: MouseEvent, path: string, name: string, dirty: boolean): void {
    // A press that starts on the X or the pin is a button press, not a drag / activate.
    if ((event.target as HTMLElement | null)?.closest('.close, .pin-btn')) {
      return;
    }
    this.tabDrag.beginPress(this.paneId(), path, name, dirty, event);
  }

  /** True for the dragged tab (dimmed, but not moved -- it stays until release). */
  protected isDragging(path: string): boolean {
    return this.tabDrag.dragging()?.path === path;
  }

  /** Show the 2px drop-line just before tab `i` in this pane. */
  protected dropBefore(i: number): boolean {
    const t = this.tabDrag.dropTarget();
    return !!t && t.kind === 'strip' && t.paneId === this.paneId() && t.index === i;
  }

  /** Show the drop-line after the last tab (drop past the end / onto the pane body). */
  protected dropAtEnd(): boolean {
    const t = this.tabDrag.dropTarget();
    const count = this.panes.pane(this.paneId())?.tabs.length ?? 0;
    return !!t && t.kind !== 'band' && t.paneId === this.paneId() && t.index >= count && count > 0;
  }

  protected openMenu(event: MouseEvent, path: string): void {
    event.preventDefault();
    event.stopPropagation();
    this.menu.set(tabMenuAt(event, path, this.paneId(), this.views.views().length));
  }

  protected closeMenu(): void {
    this.menu.set(null);
  }

  protected pinnable(path: string): boolean {
    return pinnableTab(this.editor, path);
  }

  /** The pin glyph of a pinned tab (req-496): a click unpins, and neither activates the tab nor starts a drag. */
  protected onUnpin(event: MouseEvent, path: string): void {
    event.stopPropagation();
    this.editor.togglePin(path);
  }
}
