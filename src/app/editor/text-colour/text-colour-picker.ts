// i18n: catalog
import { ChangeDetectionStrategy, Component, ElementRef, afterNextRender, inject, input, output } from '@angular/core';

import { SPAN_COLORS, SPAN_COLOR_TOKENS, type SpanColor } from '../../../../shared/markdown/color-span';
import type { TextColour } from '@markdown-surface/text-colour';
import { I18nPipe } from '../../i18n';

/** The keys the picker keeps for itself (req-440 defect: Enter went to the editor). */
// i18n-ignore -- KeyboardEvent.key values, not text
const OWN_KEYS = new Set(['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp', 'Home', 'End', 'Enter', ' ', 'Escape']);

/**
 * The one *Text color* picker (req-440, board *Editor context menu* cell 4): the theme colours as
 * swatches (req-432's palette, written `[text]{.blue}` — they follow the theme) and *no colour*. No
 * free colour (owner ruling 2026-11-21). Drawn in the toolbar's *A ▾* popover and in the context
 * menu's *Format ›*; a pure emitter. It keeps its keys: the arrows move between the swatches, Enter
 * (or Space) picks the focused one, Escape asks to close — none of them reaches the editor.
 */
@Component({
  selector: 'app-text-colour-picker',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [I18nPipe],
  templateUrl: './text-colour-picker.html',
  styleUrl: './text-colour-picker.css',
  host: { '(keydown)': 'onKey($event)' },
})
export class TextColourPicker {
  /** The colour of the span at the selection, if any; null = none. */
  readonly current = input<TextColour | null>(null);
  /** Puts the focus on the current swatch (or the first) when the picker appears. */
  readonly autofocus = input(false);
  /** A colour was picked: a palette name, or null for *no colour*. */
  readonly pick = output<TextColour | null>();
  /** Escape: the host closes the picker. */
  readonly dismiss = output<void>();

  protected readonly palette: readonly SpanColor[] = SPAN_COLORS;
  protected readonly tokens = SPAN_COLOR_TOKENS;
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  constructor() {
    afterNextRender(() => {
      if (this.autofocus()) {
        (this.swatches().find((b) => b.classList.contains('on')) ?? this.swatches()[0])?.focus();
      }
    });
  }

  protected onKey(event: KeyboardEvent): void {
    if (!OWN_KEYS.has(event.key)) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const swatches = this.swatches();
    const at = swatches.indexOf(document.activeElement as HTMLButtonElement);
    switch (event.key) {
      case 'Escape':
        this.dismiss.emit();
        return;
      case 'Enter':
      case ' ':
        if (at >= 0) {
          swatches[at]!.click();
        }
        return;
      case 'Home':
        swatches[0]?.focus();
        return;
      case 'End':
        swatches[swatches.length - 1]?.focus();
        return;
      default: {
        const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : -1;
        const next = at < 0 ? 0 : (at + step + swatches.length) % swatches.length;
        swatches[next]?.focus();
      }
    }
  }

  private swatches(): HTMLButtonElement[] {
    return [...this.host.nativeElement.querySelectorAll<HTMLButtonElement>('button.dot')];
  }
}
