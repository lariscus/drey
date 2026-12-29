import { Injectable, computed, effect, inject, untracked } from '@angular/core';
import { piaOn } from '../../../shared/pia-switch';
import { SettingsService } from './settings.service';

/** Whether Pia is switched on, for the window and for the plugins that lead to her (ADR-0219). */
@Injectable({ providedIn: 'root' })
export class PiaPresence {
  private readonly settings = inject(SettingsService);
  private readonly listeners = new Set<() => void>();

  readonly on = computed(() => piaOn(this.settings.config()));

  constructor() {
    let last = untracked(this.on);
    effect(() => {
      if (this.on() !== last) {
        last = this.on();
        untracked(() => [...this.listeners].forEach((listener) => listener()));
      }
    });
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}
