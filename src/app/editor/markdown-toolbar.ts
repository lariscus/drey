// i18n: catalog
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';

import type { ToolbarButtonContrib } from '../../../shared/plugin-api/renderer';
import type { TextColour } from '@markdown-surface/text-colour';
import { ToolbarAction, paragraphStyleOf } from '@markdown-surface/toolbar-commands';
import { Icon } from '../icons/icon';
import { I18nPipe } from '../i18n';
import { KeybindingService } from '../keybindings';
import { ToolbarContributionsService } from '../plugin-host';
import { TextColourPicker } from './text-colour/text-colour-picker';
import { NgTemplateOutlet } from '@angular/common';
import { BASE_ITEMS, CALLOUT_ROWS, FORMAT_ROWS, INSERT_ROWS, MenuRow, PARAGRAPH_ROWS, RARE_ROWS, StripItem, ToolbarDocumentRow, pluginItem } from './toolbar-items';
import { overflowingSlots, stripWidth } from './toolbar-overflow';
import { OverlayGuardDirective } from '../services/overlay-guard.directive';

type MenuId = 'more' | 'paragraph' | 'colour' | 'table' | 'format' | 'insert' | 'plugin';

/** One run of same-group items, so the bar and the … menu draw a separator between runs. */
interface ItemRun {
  readonly group: number;
  readonly items: readonly StripItem[];
}

function runsOf(items: readonly StripItem[]): readonly ItemRun[] {
  const runs: { group: number; items: StripItem[] }[] = [];
  for (const it of items) {
    const last = runs[runs.length - 1];
    if (last !== undefined && last.group === it.group) {
      last.items.push(it);
    } else {
      runs.push({ group: it.group, items: [it] });
    }
  }
  return runs;
}

/** The … menu's width, for the anchor's clamp to the window. */
const MENU_WIDTH = 300;
/** A menu keeps this much height even with its trigger near the window's bottom edge. */
const MENU_MIN_ROOM = 120;

/**
 * The editor's formatting toolbar and its … menu (req-468). The bar holds the
 * frequent editing actions in three groups -- marks · paragraph · insert --
 * and the one … menu, always rightmost: *Formatting* (whatever left the bar,
 * in the bar's order, then the rare commands) above *Document* (the rows the
 * host hands in). When the bar is narrow, buttons move into … by priority
 * (C, then B, then A), measured with a ResizeObserver -- no scrolling, no
 * second row; … itself and the host's buttons never leave. Hidden (`stripShown` off), every button is in …: that is the
 * note editor's default since req-728, and the strip is pinned from the …
 * menu's *Formatting toolbar* row, the right-click menu, the `/` menu or
 * `Ctrl+F1`.
 *
 * The host's own buttons (Save, the mode switch) are projected between the
 * bar and …. Pure emitter for the text: every command turns into an output
 * the host applies to its CodeMirror view.
 */
@Component({
  selector: 'app-markdown-toolbar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon, I18nPipe, NgTemplateOutlet, TextColourPicker, OverlayGuardDirective],
  host: { '[class.fill]': 'fill()', '[style.--strip-basis.px]': 'stripBasis()', role: 'toolbar' },
  templateUrl: './markdown-toolbar.html',
  styleUrl: './markdown-toolbar.css',
})
export class MarkdownToolbar {
  /** Offers *Image…* (the surface can save assets into the vault). */
  readonly imagesEnabled = input(false);
  /** Plugin buttons act on the focused pane document; a surface that is none switches them off. */
  readonly pluginButtons = input(true);
  /** The caret's line; a reader of a signal keeps the paragraph label current. */
  readonly currentLine = input<(() => string | null) | null>(null);
  /** The colour at the selection, for the picker's mark. */
  readonly currentColour = input<(() => TextColour | null) | null>(null);
  /** The document takes formatting (an editable Markdown view): the bar and *Formatting* show. */
  readonly formatting = input(true);
  /** The bar is shown (the user's preference); off, every button is in …. */
  readonly stripShown = input(true);
  /** *Formatting toolbar* in …: its checked state, `null` leaves the row out. */
  readonly toolbarToggle = input<boolean | null>(null);
  /** The chord printed on that row (`Ctrl F1`, req-728); empty prints none. */
  readonly toolbarToggleKey = input('');
  /** The … menu's *Document* group. */
  readonly documentRows = input<readonly ToolbarDocumentRow[]>([]);
  /** Fills its row and measures it: buttons that do not fit move into …. */
  readonly fill = input(false);

  readonly action = output<ToolbarAction>();
  /** Picture files chosen through *Image…*; the surface saves them into the vault. */
  readonly imageFiles = output<File[]>();
  /** *Emoji…*: open the `:emoji:` picker at the caret (ADR-0070). */
  readonly emojiPick = output<void>();
  /** *Clear formatting*: a tree command, not a `toolbar-commands.ts` reducer. */
  readonly clearFormatting = output<void>();
  /** *Formatting toolbar* in … was clicked. */
  readonly toolbarToggled = output<void>();
  /** A plugin button ran or its popover closed -- nothing left for the host to apply. */
  readonly done = output<void>();
  /** … opened (req-678): the host reads its *Document* rows afresh — a plugin's row follows the note's state. */
  readonly moreOpened = output<void>();

  protected readonly keys = inject(KeybindingService);
  private readonly contributed = inject(ToolbarContributionsService).buttons;

  protected readonly calloutRows = CALLOUT_ROWS;
  protected readonly rareRows = RARE_ROWS;
  protected readonly formatRows = FORMAT_ROWS;
  protected readonly insertRows = INSERT_ROWS;
  protected readonly paragraphRows = PARAGRAPH_ROWS;
  protected readonly gridRange = [0, 1, 2, 3, 4];

  private readonly barButtons = computed(() =>
    this.pluginButtons() ? this.contributed().filter((b) => b.placement === 'bar') : [],
  );
  protected readonly insertButtons = computed(() =>
    this.pluginButtons() ? this.contributed().filter((b) => b.placement !== 'bar') : [],
  );

  protected readonly items = computed<readonly StripItem[]>(() => [
    ...BASE_ITEMS,
    ...this.barButtons().map((button, i) => pluginItem(button, i)),
  ]);

  /** The strip's width as the ResizeObserver last reported it. */
  private readonly available = signal(Number.POSITIVE_INFINITY);

  /** The ids in … (bar order): all with the bar hidden, the overflow with `fill`, none otherwise. */
  private readonly overflowIds = computed<ReadonlySet<string>>(() => {
    const items = this.items();
    if (!this.stripShown()) {
      return new Set(items.map((i) => i.id));
    }
    return new Set(this.fill() ? overflowingSlots(items, this.available()) : []);
  });

  /** The A buttons' width is what the strip asks the row for: the path truncates before they leave. */
  protected readonly stripBasis = computed(() =>
    this.fill() && this.stripShown() && this.formatting() ? stripWidth(this.items().filter((i) => i.priority === 'A')) : 0,
  );

  protected readonly barRuns = computed(() => runsOf(this.items().filter((i) => !this.overflowIds().has(i.id))));
  protected readonly overflowRuns = computed(() => runsOf(this.items().filter((i) => this.overflowIds().has(i.id))));

  protected readonly moreShown = computed(() => this.formatting() || this.documentRows().length > 0);

  /** The paragraph picker's label: the caret line's style. */
  protected readonly paragraphLabel = computed(() => {
    const line = this.currentLine()?.() ?? null;
    const style = line === null ? 0 : paragraphStyleOf(line);
    if (style === 'quote') {
      return 'editor.toolbar.blockquote';
    }
    return PARAGRAPH_ROWS.find((row) => row.level === (style ?? 0))?.labelKey ?? 'editor.toolbar.body_text';
  });

  protected readonly menuOpen = signal<MenuId | null>(null);
  protected readonly pluginIndex = signal(-1);
  protected readonly menuPos = signal<{ x: number; y: number }>({ x: 0, y: 0 });
  /**
   * The room under the trigger (D-297): a menu taller than it scrolls inside the window instead of
   * running past its bottom edge, where its last rows could not be reached.
   */
  protected readonly menuRoom = computed(() => Math.max(MENU_MIN_ROOM, (typeof window === 'undefined' ? Infinity : window.innerHeight) - this.menuPos().y - 8));
  protected readonly currentLevel = signal<number | null>(null);
  protected readonly pickerColour = signal<TextColour | null>(null);
  protected readonly tableHover = signal<{ r: number; c: number } | null>(null);

  private readonly strip = viewChild<ElementRef<HTMLElement>>('strip');
  private readonly imageInput = viewChild<ElementRef<HTMLInputElement>>('imageInput');
  private readonly pluginPop = viewChild<ElementRef<HTMLElement>>('pluginPop');

  constructor() {
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      const el = this.strip()?.nativeElement;
      if (el === undefined || typeof ResizeObserver === 'undefined') {
        return;
      }
      const observer = new ResizeObserver((entries) => {
        const width = entries[entries.length - 1]?.contentRect.width;
        if (width !== undefined) {
          // Rounded: where the path gives way, the strip still loses a fraction of a pixel of its own share.
          this.available.set(Math.round(width));
        }
      });
      observer.observe(el);
      destroyRef.onDestroy(() => observer.disconnect());
    });

    // A plugin popover: once its box exists, let the plugin mount into it and keep it inside the window.
    effect((onCleanup) => {
      const host = this.pluginPop()?.nativeElement;
      const button = this.barButtons()[this.pluginIndex()];
      if (host === undefined || button?.popover === undefined) {
        return;
      }
      let dispose: (() => void) | undefined;
      try {
        dispose = button.popover(host, () => this.finish());
      } catch {
        dispose = undefined; // a broken plugin leaves an empty box, not a broken bar
      }
      const width = host.offsetWidth;
      untracked(() =>
        this.menuPos.update((pos) => ({ x: Math.max(8, Math.min(pos.x, window.innerWidth - width - 8)), y: pos.y })),
      );
      onCleanup(() => {
        try {
          dispose?.();
        } catch {
          // teardown of a broken plugin must not break closing the menu
        }
      });
    });
  }

  /** Test seam: sets the strip's usable width, which the ResizeObserver reports in the app. */
  setAvailableWidth(width: number): void {
    this.available.set(width);
  }

  protected labelOf(it: StripItem): string {
    return it.plugin?.title ?? '';
  }

  /** A bar button or its … row was clicked. */
  protected activate(it: StripItem, event: MouseEvent, fromMenu: boolean): void {
    switch (it.kind) {
      case 'action':
        this.emit(it.action!);
        return;
      case 'paragraph':
        this.openMenu('paragraph', event, fromMenu);
        return;
      case 'colour':
        this.openMenu('colour', event, fromMenu);
        return;
      case 'table':
        this.openMenu('table', event, fromMenu);
        return;
      case 'plugin':
        this.clickPlugin(it, event, fromMenu);
        return;
    }
  }

  protected isOpen(it: StripItem): boolean {
    const open = this.menuOpen();
    if (it.kind === 'plugin') {
      return open === 'plugin' && this.items().indexOf(it) - BASE_ITEMS.length === this.pluginIndex();
    }
    return open !== null && open === it.kind;
  }

  protected toggleMore(event: MouseEvent): void {
    if (this.menuOpen() !== 'more') {
      this.moreOpened.emit();
    }
    this.openMenu('more', event, false);
  }

  /** A sub-menu of … (*More text formats*, *Insert*) opens where … was. */
  protected openSub(which: 'format' | 'insert'): void {
    this.menuOpen.set(which);
  }

  /**
   * Opens `which` under its trigger; from a … row it opens where … was. A
   * second click on the open trigger closes it.
   */
  private openMenu(which: MenuId, event: MouseEvent, fromMenu: boolean): void {
    if (!fromMenu && this.menuOpen() === which) {
      this.closeMenu();
      return;
    }
    if (which === 'paragraph') {
      const line = this.currentLine()?.() ?? null;
      const style = line === null ? null : paragraphStyleOf(line);
      this.currentLevel.set(typeof style === 'number' ? style : null);
    }
    if (which === 'colour') {
      this.pickerColour.set(this.currentColour()?.() ?? null);
    }
    this.tableHover.set(null);
    if (!fromMenu) {
      this.anchorFrom(event);
    }
    this.menuOpen.set(which);
  }

  private clickPlugin(it: StripItem, event: MouseEvent, fromMenu: boolean): void {
    const button = it.plugin!;
    if (button.popover === undefined) {
      this.runContributed(button);
      return;
    }
    const index = this.items().indexOf(it) - BASE_ITEMS.length;
    if (!fromMenu && this.menuOpen() === 'plugin' && this.pluginIndex() === index) {
      this.closeMenu();
      return;
    }
    if (!fromMenu) {
      this.anchorFrom(event);
    }
    this.pluginIndex.set(index);
    this.menuOpen.set('plugin');
  }

  protected closeMenu(): void {
    this.menuOpen.set(null);
    this.pluginIndex.set(-1);
    this.tableHover.set(null);
  }

  /** Anchors the menu under the trigger, clamped so it stays inside the window. */
  private anchorFrom(event: MouseEvent): void {
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const right = typeof window === 'undefined' ? rect.right : window.innerWidth;
    this.menuPos.set({
      x: Math.max(8, Math.round(Math.min(rect.left, right - MENU_WIDTH - 8))),
      y: Math.round(rect.bottom + 4),
    });
  }

  protected isCellOn(r: number, c: number): boolean {
    const h = this.tableHover();
    return h !== null && r <= h.r && c <= h.c;
  }

  protected chooseImages(): void {
    this.closeMenu();
    this.imageInput()?.nativeElement.click();
  }

  protected pickImages(el: HTMLInputElement): void {
    const files = Array.from(el.files ?? []);
    el.value = ''; // picking the same file again still fires `change`
    if (files.length > 0) {
      this.imageFiles.emit(files);
    }
  }

  protected runContributed(button: ToolbarButtonContrib): void {
    this.closeMenu();
    if (button.commandId !== undefined) {
      this.keys.run(button.commandId);
    } else {
      button.run?.();
    }
    this.done.emit();
  }

  private finish(): void {
    this.closeMenu();
    this.done.emit();
  }

  protected emit(action: ToolbarAction): void {
    this.closeMenu();
    this.action.emit(action);
  }

  protected colour(colour: TextColour | null): void {
    this.emit({ kind: 'textColour', colour });
  }

  protected pickEmoji(): void {
    this.closeMenu();
    this.emojiPick.emit();
  }

  protected erase(): void {
    this.closeMenu();
    this.clearFormatting.emit();
  }

  /** A static menu row: its sub-menu, *Clear formatting*, or its action. */
  protected runRow(row: MenuRow): void {
    if (row.sub !== undefined) {
      this.openSub(row.sub);
    } else if (row.erase === true) {
      this.erase();
    } else if (row.action !== undefined) {
      this.emit(row.action);
    }
  }

  protected toggleToolbar(): void {
    this.closeMenu();
    this.toolbarToggled.emit();
  }

  protected runDocumentRow(row: ToolbarDocumentRow): void {
    this.closeMenu();
    if (row.disabled !== true) {
      row.run();
    }
  }
}
