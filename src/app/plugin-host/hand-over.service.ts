import { Injectable } from '@angular/core';
import type { HandOverExtras } from '../../../shared/plugin-api/renderer';

/** Who opens the work a chat's build line names (`editor.registerHandOver`): the plugin that started it. */
@Injectable({ providedIn: 'root' })
export class HandOverService {
  private readonly openers = new Set<HandOverExtras>();

  register(extras: HandOverExtras = {}): () => void {
    const entry = { ...extras };
    this.openers.add(entry);
    return () => void this.openers.delete(entry);
  }

  /** Opens what a line's `ref` names, through the first plugin that can. */
  open(ref: string): void {
    [...this.openers].find((entry) => entry.open !== undefined)?.open?.(ref);
  }
}
