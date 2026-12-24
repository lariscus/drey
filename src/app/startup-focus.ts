/** Puts the caret into the text the pane shows, unless something else has the keys already. */
export function focusShownText(paneId: string): void {
  if (document.activeElement !== null && document.activeElement !== document.body) {
    return;
  }
  document.querySelector<HTMLElement>(`[data-pane-id="${CSS.escape(paneId)}"] .cm-content`)?.focus({ preventScroll: true });
}
