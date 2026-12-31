import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  signal,
  viewChildren,
} from '@angular/core';
import { I18nPipe, I18nService } from '../i18n';
import { Icon, type IconName } from '../icons/icon';
import { ScrollStrip } from '../scroll-strip';
import { MenuKeysDirective } from '../services/menu-keys.directive';
import { OverlayGuardDirective } from '../services/overlay-guard.directive';
import { DockService, DockSide, PanelId } from './dock.service';
import { MenuFitDirective, type MenuPoint } from './menu-fit';
import { WidgetRegistryService } from './widget-registry.service';

/** One strip button: a panel of this dock, open or closed. */
interface StripItem {
  readonly id: PanelId;
  readonly title: string;
  /** Null for a plugin widget that names no glyph -- `letter` shows instead. */
  readonly icon: IconName | null;
  readonly letter: string;
  readonly open: boolean;
  /** Its slot in the dock's list, which also holds the panels behind the `⋯`. */
  readonly index: number;
  /** "Show Tasks" / "Hide Tasks". */
  readonly label: string;
  /** The panel's name plus its status value, when it has one. */
  readonly tip: string;
  /** SDK 1.67: the panel is closed and says something needs a look -- the orange LED on the icon. */
  readonly attention: boolean;
}

/** What is open over the strip: the list behind the `⋯`, or the menu of one panel. */
type StripMenu = { readonly kind: 'more'; readonly at: MenuPoint } | { readonly kind: 'panel'; readonly id: PanelId; readonly at: MenuPoint };

/**
 * The icon row at the top of a dock: one toggle per
 * panel that has an icon in this view, in dock order. The other panels of the dock wait behind the `⋯` after the
 * last icon (`DockService.behindMore`); its dot says that one of them has news. A right-click on an icon or on a row
 * of that menu changes which it is, for this view. A click opens or closes the
 * panel, a drag moves it to another slot or dock -- the same press gesture
 * as a panel header, so a closed panel stays movable. A closed panel shows
 * nowhere else; its status value rides the icon's tooltip.
 */
@Component({
  selector: 'app-dock-strip',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [I18nPipe, Icon, MenuFitDirective, MenuKeysDirective, OverlayGuardDirective, ScrollStrip],
  templateUrl: './dock-strip.html',
  styleUrl: './dock-strip.css',
})
export class DockStrip {
  protected readonly dock = inject(DockService);
  private readonly registry = inject(WidgetRegistryService);
  private readonly i18n = inject(I18nService);

  readonly side = input.required<DockSide>();

  protected readonly menu = signal<StripMenu | null>(null);

  private readonly all = computed<StripItem[]>(() => {
    // Tracked so plugin statuses in the tooltips follow the same tick the
    // panel headers re-render on.
    this.registry.statusVersion();
    return this.dock.idsFor(this.side()).map((id, index) => {
      const descriptor = this.registry.descriptor(id);
      const title = descriptor?.title ?? id;
      const open = !this.dock.closed(id);
      const attention = !open && (descriptor?.attention?.() ?? false);
      const news = attention ? ` · ${this.i18n.t('dock.strip.news')}` : '';
      const label = `${open ? 'Hide' : 'Show'} ${title}${news}`;
      const status = descriptor?.status?.({ collapsed: !open }) ?? null;
      return {
        id,
        index,
        title,
        icon: descriptor?.icon ?? null,
        letter: title.charAt(0).toUpperCase(),
        open,
        label,
        tip: `${status === null ? title : `${title} · ${status}`}${news}`,
        attention,
      };
    });
  });

  /** The panels with an icon. */
  protected readonly items = computed(() => this.all().filter((item) => !this.dock.behindMore(item.id)));

  /** The panels behind the `⋯`, by name. */
  protected readonly more = computed(() =>
    this.all()
      .filter((item) => this.dock.behindMore(item.id))
      .sort((a, b) => a.title.localeCompare(b.title)),
  );
  protected readonly moreNews = computed(() => this.more().some((item) => item.attention));

  /** While a panel drag targets this dock: the icon its slot is in front of, `last` after them all; else null. */
  protected readonly dropBefore = computed<PanelId | null>(() => {
    const slot = this.dock.dropDock() === this.side() ? this.dock.dropIndex() : null;
    return slot === null ? null : (this.items().find((item) => item.index >= slot)?.id ?? 'last');
  });

  private readonly buttons = viewChildren<ElementRef<HTMLButtonElement>>('btn');

  constructor() {
    // Hand the button boxes to `DockService`: a drag over the strip picks
    // its slot from them.
    effect((onCleanup) => {
      const registered = this.buttons().map((ref) => ({
        id: ref.nativeElement.dataset['widget'] ?? '',
        el: ref.nativeElement,
      }));
      for (const { id, el } of registered) {
        this.dock.registerStripEl(id, el);
      }
      onCleanup(() => {
        for (const { id, el } of registered) {
          this.dock.unregisterStripEl(id, el);
        }
      });
    });
  }

  /** Below the `⋯`, at its left edge. */
  protected openMore(event: MouseEvent): void {
    const { left, bottom } = (event.currentTarget as HTMLElement).getBoundingClientRect();
    this.menu.set({ kind: 'more', at: { x: left, y: bottom + 4 } });
  }

  /** A right-click, the ContextMenu key or Shift+F10 on an icon or a row behind the `⋯`. */
  protected openPanelMenu(id: PanelId, event: MouseEvent): void {
    event.preventDefault();
    this.menu.set({ kind: 'panel', id, at: { x: event.clientX, y: event.clientY } });
  }

  protected closeMenu(): void {
    this.menu.set(null);
  }

  protected show(id: PanelId): void {
    this.closeMenu();
    this.dock.toggle(id);
  }

  protected setTucked(id: PanelId, tucked: boolean): void {
    this.closeMenu();
    if (tucked) {
      this.dock.tuck(id);
    } else {
      this.dock.keepIcon(id);
    }
  }

  /**
   * The mouse goes through the press gesture on `mousedown`; this catches
   * the activations that carry no pointer (Enter / Space, assistive tech).
   */
  protected onClick(id: PanelId, event: MouseEvent): void {
    if (event.detail === 0) {
      this.dock.toggle(id);
    }
  }
}
