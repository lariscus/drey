import { expect, type Locator } from '@playwright/test';

/** The editor's three modes as the mode button's `data-mode` names them (req-373). */
export type EditorMode = 'view' | 'live' | 'source';

/**
 * Picks an editor mode through the meta bar's mode button (req-373): one icon
 * button naming the current mode, whose menu lists View, Live Preview and
 * Source. `scope` is the editor to act on (default: the first `app-editor`
 * of the page); a no-op when that mode is already on.
 */
export async function setEditorMode(scope: Locator, mode: EditorMode): Promise<void> {
  const button = scope.locator('.chrome .mode-switch').first();
  if ((await button.getAttribute('data-mode')) === mode) {
    return;
  }
  await button.click();
  await scope.page().locator('.mode-menu [role="menuitemradio"][data-mode="' + mode + '"]').click();
  await expect(button).toHaveAttribute('data-mode', mode);
}
