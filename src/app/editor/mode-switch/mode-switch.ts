import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  effect,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { I18nPipe } from '../../i18n';
import { Icon, type IconName } from '../../icons/icon';
import { OverlayGuardDirective } from '../../services/overlay-guard.directive';
import type { EditorViewMode } from '../editor-prefs.service';

/** One row of the mode menu: the mode, its glyph and its catalog label. */
interface ModeRow {
  readonly mode: EditorViewMode;
  readonly icon: IconName;
  readonly labelKey: string;
}

/** The menu's rows, from the least to the most raw view. */
export const EDITOR_MODE_ROWS: readonly ModeRow[] = [
  { mode: 'view', icon: 'eye', labelKey: 'editor.mode.view' },
  { mode: 'live', icon: 'pencil', labelKey: 'editor.mode.live' },
  { mode: 'source', icon: 'code-xml', labelKey: 'editor.mode.source' },
];

/**
 * The meta bar's mode switch (req-373): one icon button showing
 * the current mode's glyph, whose menu lists View, Live Preview and Source as
 * a radio group with a check on the current one. A menu button by the
 * WAI-ARIA pattern: Enter / Space / ArrowDown open it on the current mode,
 * ArrowUp on the last; inside, the arrows, Home and End move, Enter picks,
 * Escape closes and returns focus to the button, Tab closes. It only reports
 * the pick -- the editor owns the mode.
 */
@Component({
  selector: 'app-editor-mode-switch',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [I18nPipe, Icon, OverlayGuardDirective],
  templateUrl: './mode-switch.html',
  styleUrl: './mode-switch.css',
})
export class EditorModeSwitch {
  readonly mode = input.required<EditorViewMode>();
  readonly disabled = input(false);
  /** The modes offered; a PlantUML file has View and Source only (req-654c). */
  readonly modes = input<readonly EditorViewMode[]>(['view', 'live', 'source']);
  readonly modeChange = output<EditorViewMode>();

  protected readonly rows = computed(() => EDITOR_MODE_ROWS.filter((r) => this.modes().includes(r.mode)));
  protected readonly current = computed(
    () => this.rows().find((r) => r.mode === this.mode()) ?? this.rows().find((r) => r.mode === 'source') ?? EDITOR_MODE_ROWS[1],
  );
  protected readonly menu = signal<{ x: number; y: number; focus: 'current' | 'last' } | null>(null);
  private readonly trigger = viewChild.required<ElementRef<HTMLButtonElement>>('trigger');
  private readonly menuEl = viewChild<ElementRef<HTMLElement>>('menuEl');

  constructor() {
    effect(() => {
      const el = this.menuEl()?.nativeElement;
      const m = this.menu();
      if (el === undefined || m === null) {
        return;
      }
      const items = this.items(el);
      const current = el.querySelector<HTMLButtonElement>('[aria-checked="true"]');
      (m.focus === 'last' ? items[items.length - 1] : (current ?? items[0]))?.focus();
    });
  }

  protected toggle(): void {
    if (this.menu() !== null) {
      this.close();
    } else {
      this.open('current');
    }
  }

  protected onTriggerKey(event: KeyboardEvent): void {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      this.open(event.key === 'ArrowUp' ? 'last' : 'current');
    }
  }

  protected onMenuKey(event: KeyboardEvent): void {
    const el = this.menuEl()?.nativeElement;
    if (el === undefined) {
      return;
    }
    const items = this.items(el);
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    const move = (to: number): void => {
      event.preventDefault();
      items[(to + items.length) % items.length]?.focus();
    };
    switch (event.key) {
      case 'ArrowDown':
        return move(at + 1);
      case 'ArrowUp':
        return move(at < 0 ? items.length - 1 : at - 1);
      case 'Home':
        return move(0);
      case 'End':
        return move(items.length - 1);
      case 'Escape':
        event.preventDefault();
        event.stopPropagation();
        this.close(true);
        return;
      case 'Tab':
        this.close();
        return;
    }
  }

  protected pick(mode: EditorViewMode): void {
    this.close(true);
    this.modeChange.emit(mode);
  }

  protected close(refocus = false): void {
    this.menu.set(null);
    if (refocus) {
      this.trigger().nativeElement.focus();
    }
  }

  private open(focus: 'current' | 'last'): void {
    const rect = this.trigger().nativeElement.getBoundingClientRect();
    this.menu.set({ x: Math.max(8, Math.round(rect.right - 160)), y: Math.round(rect.bottom + 4), focus });
  }

  private items(menu: HTMLElement): HTMLButtonElement[] {
    return Array.from(menu.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
  }
}
