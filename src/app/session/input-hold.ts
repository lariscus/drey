/** Where text is typed; the title bar and the dialogs are outside, so the window can always be closed. */
const TYPING_AREA = '[data-typing-area]';

/** Takes keys and clicks from the window's content until {@link release}: what is typed then would be kept nowhere. */
export class InputHold {
  private focused: Element | null = null;

  hold(): void {
    this.focused = document.activeElement;
    document.querySelectorAll(TYPING_AREA).forEach((area) => area.setAttribute('inert', ''));
  }

  release(): void {
    document.querySelectorAll(TYPING_AREA).forEach((area) => area.removeAttribute('inert'));
    if (this.focused instanceof HTMLElement) {
      this.focused.focus();
    }
    this.focused = null;
  }
}
