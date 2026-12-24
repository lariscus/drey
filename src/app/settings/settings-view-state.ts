import { Injectable, signal } from '@angular/core';

/**
 * Where the Settings tab stood when it was closed (req-711): the page, the section a page was asked to
 * reveal, the scroll position and the folds of the category tree. Kept for the running app only — the
 * session restores the tab's presence, nothing else.
 */
@Injectable({ providedIn: 'root' })
export class SettingsViewState {
  readonly category = signal<string | null>(null);
  readonly section = signal<string | null>(null);
  readonly scrollTop = signal(0);
  readonly expanded = signal<Readonly<Record<string, boolean>>>({});
}
