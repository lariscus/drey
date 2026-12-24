import { expect, type Page } from '@playwright/test';
import { tabSelector } from './tabs';

/**
 * Waits until the note whose path ends in `name` is the ACTIVE tab, and its editor is there.
 *
 * A click in the file tree opens its note asynchronously (the read comes first, the tab after it), and
 * the daily note that start-up opened already shows an `app-editor .cm-content`. A bare
 * `expect(... .cm-content).toBeVisible()` after the click is therefore satisfied by the OLD note, and the
 * next step races the open. The signal that cannot be satisfied by anything else is the active tab whose
 * `title` is the document path (the band's card and a docked pane's bar both carry it).
 */
export async function expectActiveNote(page: Page, name: string): Promise<void> {
  await expect(page.locator(tabSelector(`.active[title$="${name}"]`)).first()).toBeVisible();
  await expect(page.locator('app-editor .cm-content').first()).toBeVisible();
}
