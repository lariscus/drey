/**
 * Whether the owner went on somewhere else while a shell started. A slow shell takes seconds: the terminal must not
 * take the keys from the note he has begun to type in by then.
 */
export function watchOwner(panel: () => HTMLElement | null): { readonly wentOn: () => boolean; readonly stop: () => void } {
  let away = false;
  const look = (event: Event): void => {
    if (event instanceof KeyboardEvent && (event.repeat || ['Control', 'Shift', 'Alt', 'Meta'].includes(event.key))) {
      return; // Still the chord that opened the terminal.
    }
    away = panel()?.contains(event.target as Node | null) !== true;
  };
  document.addEventListener('keydown', look, true);
  document.addEventListener('pointerdown', look, true);
  return {
    wentOn: () => away,
    stop: () => {
      document.removeEventListener('keydown', look, true);
      document.removeEventListener('pointerdown', look, true);
    },
  };
}
