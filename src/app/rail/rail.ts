import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { Icon } from '../icons/icon';
import { I18nPipe } from '../i18n';
import { KeybindingService } from '../keybindings';
import { EditorService } from '../services/editor.service';
import { MenuKeysDirective } from '../services/menu-keys.directive';
import { OverlayGuardDirective } from '../services/overlay-guard.directive';
import { SettingsTabService } from '../settings/settings-tab.service';
import { MenuService } from '../titlebar';
import { ViewService } from '../views';
import { WorkspaceService } from '../workspace';
import { RAIL_ITEM_PITCH, columnHeight, fitRail, switcherBlockHeight } from './rail-layout';
import { RailWorkspaces } from './rail-workspaces';
import { tilesIn, workspaceListHeight } from './rail-workspaces-layout';
import { RailService, type RailEntry } from './rail.service';

/** Which popup is open, and where (fixed coordinates). */
type RailPopup =
  | { readonly kind: 'new'; readonly x: number; readonly y: number }
  | { readonly kind: 'overflow'; readonly x: number; readonly y: number }
  | { readonly kind: 'help'; readonly x: number; readonly bottom: number }
  | { readonly kind: 'context'; readonly key: string; readonly x: number; readonly y: number };

/** What the rail's button template is given: one entry. */
export interface RailButtonContext {
  readonly $implicit: RailEntry;
}

/**
 * The left rail (req-493): 44 px on the window's left edge below the
 * title bar, in groups (req-741). First the plus: its menu holds the note and what the plugins make new
 * (`RailItemSpec.creates`). Below it
 * the actions -- the items plugins register with `ui.registerRailItem` that run
 * a command or open a tab -- in the owner's order, below them every workspace
 * (`RailWorkspaces`, ADR-0149). Above the foot the
 * switchers, the items that open a view, in a group on the content surface the
 * way the title bar draws its view tabs; no line between the groups.
 * When the window is too short the workspaces shrink first and scroll, then the actions fold into `⋯`, a switcher
 * only when not even `⋯` fits above them. At the foot, base-owned and fixed,
 * a slot (`railFoot`), Help and Settings. Dock panels never sit
 * here -- every dock keeps its own icon strip.
 */
@Component({
  selector: 'app-rail',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon, I18nPipe, MenuKeysDirective, NgTemplateOutlet, OverlayGuardDirective, RailWorkspaces],
  templateUrl: './rail.html',
  styleUrl: './rail.css',
})
export class Rail {
  private readonly rail = inject(RailService);
  protected readonly keys = inject(KeybindingService);
  private readonly editor = inject(EditorService);
  private readonly views = inject(ViewService);
  private readonly settingsTab = inject(SettingsTabService);
  private readonly workspaces = inject(WorkspaceService).workspaces;
  protected readonly menu = inject(MenuService);

  private readonly bodyEl = viewChild.required<ElementRef<HTMLElement>>('body');
  /** The height from the rail's top to its foot; unmeasured (no layout yet) counts as room for all. */
  private readonly height = signal(Number.POSITIVE_INFINITY);
  private dragKey: string | null = null;

  protected readonly popup = signal<RailPopup | null>(null);

  /** The rows of the plus after the note. */
  protected readonly creators = this.rail.creators;
  protected readonly creatorWaits = computed(() => this.creators().some((entry) => this.hasBadge(entry)));

  /** The height below the plus. */
  private readonly room = computed(() => this.height() - RAIL_ITEM_PITCH);

  private readonly fit = computed(() => {
    const { actions, switchers } = this.rail.groups();
    // The list of workspaces shrinks first, down to one tile; only then an action folds.
    const room = this.room() - workspaceListHeight(Math.min(1, this.workspaces().length));
    return fitRail(actions.visible.length, switchers.visible.length, room, actions.hidden.length + switchers.hidden.length);
  });
  /** How many workspaces have a tile in view; the others are scrolled to. */
  protected readonly shownWorkspaces = computed(() => {
    const { actions, switchers, overflow } = this.fit();
    return tilesIn(this.workspaces().length, this.room() - columnHeight(actions + (overflow ? 1 : 0)) - switcherBlockHeight(switchers));
  });
  protected readonly shownActions = computed(() => this.rail.groups().actions.visible.slice(0, this.fit().actions));
  protected readonly shownSwitchers = computed(() => this.rail.groups().switchers.visible.slice(0, this.fit().switchers));
  protected readonly overflow = computed(() => this.fit().overflow);
  /** The `⋯` menu: what did not fit, the actions and then the switchers, then what the owner hid. */
  protected readonly folded = computed(() => {
    const { actions, switchers } = this.rail.groups();
    return [
      ...actions.visible.slice(this.fit().actions),
      ...switchers.visible.slice(this.fit().switchers),
      ...actions.hidden,
      ...switchers.hidden,
    ];
  });
  protected readonly helpRows = computed(() => this.menu.menus().find((m) => m.id === 'help')?.rows ?? []);

  /** Types the `let-entry` of the button template. */
  static ngTemplateContextGuard(dir: NgTemplateOutlet<RailButtonContext>): dir is NgTemplateOutlet<RailButtonContext> {
    return true;
  }

  constructor() {
    const destroy = inject(DestroyRef);
    afterNextRender(() => {
      const el = this.bodyEl().nativeElement;
      this.remeasure();
      if (typeof ResizeObserver !== 'undefined') {
        const observer = new ResizeObserver(() => this.remeasure());
        observer.observe(el);
        destroy.onDestroy(() => observer.disconnect());
      }
    });
  }

  /** Reads the rail's height again: the ResizeObserver's step, and a spec's with a height of its own. */
  remeasure(): void {
    const el = this.bodyEl().nativeElement;
    this.height.set(el.clientHeight > 0 ? el.clientHeight : Number.POSITIVE_INFINITY);
  }

  protected isActive(entry: RailEntry): boolean {
    const target = entry.spec.opens;
    switch (target.kind) {
      case 'tab':
        return this.editor.activeKind() === target.docKind && this.editor.activePath() === target.path;
      case 'view':
        return this.views.activeId() === target.viewId;
      case 'command':
        return false;
    }
  }

  protected hasBadge(entry: RailEntry): boolean {
    return this.rail.hasBadge(entry.key);
  }

  protected titleOf(entry: RailEntry): string {
    const target = entry.spec.opens;
    const command = target.kind === 'command' ? target.commandId : entry.spec.shortcutCommandId;
    return command === undefined ? entry.spec.label : this.keys.titled(entry.spec.label, command);
  }

  protected open(entry: RailEntry): void {
    this.popup.set(null);
    const target = entry.spec.opens;
    switch (target.kind) {
      case 'tab': {
        const doc = this.editor.resolveDoc(target.path);
        if (doc !== null) {
          this.editor.activate(doc.key);
        } else {
          entry.openTab?.(target.path);
        }
        return;
      }
      case 'view':
        this.views.switchTo(target.viewId);
        return;
      case 'command':
        this.keys.run(target.commandId);
        return;
    }
  }

  protected newNote(): void {
    this.popup.set(null);
    this.keys.run('note.new');
  }

  protected openBeside(kind: 'new' | 'overflow', event: MouseEvent): void {
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    this.popup.set({ kind, x: rect.right + 4, y: rect.top });
  }

  protected openHelp(event: MouseEvent): void {
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    this.popup.set({ kind: 'help', x: rect.right + 4, bottom: window.innerHeight - rect.bottom });
  }

  protected openContext(event: MouseEvent, entry: RailEntry): void {
    event.preventDefault();
    this.popup.set({ kind: 'context', key: entry.key, x: event.clientX + 2, y: event.clientY + 2 });
  }

  protected hide(key: string): void {
    this.popup.set(null);
    this.rail.hide(key);
  }

  protected reset(): void {
    this.popup.set(null);
    this.rail.reset();
  }

  protected runHelp(run: (() => void) | undefined): void {
    this.popup.set(null);
    run?.();
  }

  protected openSettings(): void {
    this.popup.set(null);
    this.settingsTab.open();
  }

  protected close(): void {
    this.popup.set(null);
  }

  protected onDragStart(event: DragEvent, entry: RailEntry): void {
    this.dragKey = entry.key;
    event.dataTransfer?.setData('text/x-drey-rail', entry.key);
    if (event.dataTransfer !== null) {
      event.dataTransfer.effectAllowed = 'move';
    }
  }

  protected onDragOver(event: DragEvent): void {
    if (this.dragKey !== null) {
      event.preventDefault();
    }
  }

  protected onDrop(event: DragEvent, before: RailEntry | null): void {
    if (this.dragKey === null) {
      return;
    }
    event.preventDefault();
    if (before?.key !== this.dragKey) {
      this.rail.move(this.dragKey, before?.key ?? null);
    }
    this.dragKey = null;
  }

  protected onDragEnd(): void {
    this.dragKey = null;
  }
}
