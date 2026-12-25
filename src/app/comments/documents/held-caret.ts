interface Held {
  readonly id: string;
  readonly field: HTMLTextAreaElement;
}

/**
 * The field of a card he is typing in. What is drawn anew takes the card out of the page and the focus with it, before
 * anybody can ask for it; so it is remembered from the moment he enters the field until he goes somewhere else.
 */
export class HeldCaret {
  private held: Held | null = null;

  constructor(
    private readonly page: HTMLElement,
    /** Whether the card of `id` still has a field to type in. */
    private readonly isTyping: (id: string) => boolean,
  ) {
    document.addEventListener('focusin', this.onFocus, true);
    document.addEventListener('pointerdown', this.onPointer, true);
  }

  /** He was typing, and the focus is nowhere now. */
  isLost(): boolean {
    const { held } = this;
    if (held !== null && !this.isTyping(held.id)) {
      this.held = null;
    }
    return this.held !== null && (document.activeElement ?? document.body) === document.body;
  }

  /** Puts the focus back into the field the card has now; nothing while the card is not drawn yet. */
  giveBack(): void {
    if (!this.isLost() || this.held === null) {
      return;
    }
    const { id } = this.held;
    const now = [...this.page.querySelectorAll<HTMLElement>('app-review-card')].find((card) => card.dataset['card'] === id)?.querySelector('textarea');
    now?.focus({ preventScroll: true });
  }

  dispose(): void {
    this.held = null;
    document.removeEventListener('focusin', this.onFocus, true);
    document.removeEventListener('pointerdown', this.onPointer, true);
  }

  private readonly onFocus = ({ target }: Event): void => {
    const id = target instanceof HTMLTextAreaElement && this.page.contains(target) ? target.closest<HTMLElement>('app-review-card')?.dataset['card'] : undefined;
    const before = this.held;
    this.held = id === undefined ? null : { id, field: target as HTMLTextAreaElement };
    // The card was drawn anew, and whoever focused its new field (the card does so itself too), he goes on where he was.
    if (this.held !== null && before?.id === id && before !== null && !before.field.isConnected) {
      this.held.field.setSelectionRange(before.field.selectionStart, before.field.selectionEnd);
    }
  };

  private readonly onPointer = ({ target }: Event): void => {
    if (this.held !== null && target !== this.held.field) {
      this.held = null;
    }
  };
}
