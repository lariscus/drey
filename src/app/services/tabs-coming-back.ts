import { Injectable, signal } from '@angular/core';

/**
 * Whether a session is being restored: its tabs take the front one after another, so what a tab's body does on
 * being shown waits until the layout stands.
 */
@Injectable({ providedIn: 'root' })
export class TabsComingBack {
  readonly active = signal(false);
}
