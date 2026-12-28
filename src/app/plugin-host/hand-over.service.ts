import { Injectable, inject } from '@angular/core';
import type { HandOverAnswer, HandOverCard, HandOverExtras, HandOverOutcome, HandOverProvider } from '../../../shared/plugin-api/renderer';
import { MetaBarItemsService } from './meta-bar-items.service';

/**
 * The hand-over seam (SDK 1.113, req-677): what hands a document over for implementation. Since SDK 1.116
 * (req-684) the first plugin provider that answers comes first — the tickets plugin's **Build**, under its
 * palette command's checks; it answers the outcome and, where the action is off, the sentence that says
 * why — and the bar's primary action (`MetaBarItemsService.primaryAction`) only for a document no provider
 * claims. The Assistant's `build` tool asks here when "build it" is said in a chat, so the chat and the bar
 * can never take different paths. A provider may also open what an outcome names and take a plain order.
 */
@Injectable({ providedIn: 'root' })
export class HandOverService {
  private readonly metaBar = inject(MetaBarItemsService);
  private readonly providers: { readonly owner: string; readonly provide: HandOverProvider; readonly extras: HandOverExtras }[] = [];

  register(owner: string, provide: HandOverProvider, extras: HandOverExtras = {}): () => void {
    const entry = { owner, provide, extras };
    this.providers.push(entry);
    return () => {
      const at = this.providers.indexOf(entry);
      if (at >= 0) {
        this.providers.splice(at, 1);
      }
    };
  }

  async answer(vaultId: string, path: string): Promise<HandOverAnswer | null> {
    for (const entry of [...this.providers]) {
      const given = await entry.provide({ vaultId, path }).catch(() => null);
      if (given === null) {
        continue;
      }
      return given.kind === 'refused' ? given : { ...given, source: 'plugin' };
    }
    const bar = this.metaBar.primaryAction(vaultId, path);
    return bar === null ? null : { kind: 'action', source: 'bar', labelKey: bar.labelKey, ...(bar.params !== undefined ? { params: bar.params } : {}), run: () => bar.run() };
  }

  /** Opens what an outcome's `ref` names, through the first provider that can. */
  open(ref: string): void {
    this.providers.find((entry) => entry.extras.open !== undefined)?.extras.open?.(ref);
  }

  /** SDK 1.117 (req-686): the card of what `ref` started, from the first provider that draws one; null when none does. */
  card(ref: string, note?: string): HandOverCard | null {
    const drawer = this.providers.find((entry) => entry.extras.card !== undefined);
    return drawer?.extras.card === undefined ? null : drawer.extras.card(ref, note);
  }

  /** SDK 1.202: whether a provider takes a plain order now. */
  takesOrders(): boolean {
    return this.providers.some((entry) => entry.extras.order !== undefined && (entry.extras.takesOrders?.() ?? true));
  }

  /** SDK 1.278: the plugin that takes orders now, or has the sentence where none does; null when none does either. */
  workPlugin(): string | null {
    const taker = this.providers.find((entry) => entry.extras.order !== undefined && (entry.extras.takesOrders?.() ?? true));
    return (taker ?? this.providers.find((entry) => entry.extras.workAnswer !== undefined))?.owner ?? null;
  }

  /** SDK 1.215: the sentence of the first provider that has one for work only its own places do; null when none has. */
  workAnswer(): string | null {
    return this.providers.find((entry) => entry.extras.workAnswer !== undefined)?.extras.workAnswer?.() ?? null;
  }

  /** A plain order in the owner's words, through the first provider that takes orders; null when none does. */
  async order(text: string): Promise<HandOverOutcome | null> {
    const taker = this.providers.find((entry) => entry.extras.order !== undefined);
    return taker?.extras.order === undefined ? null : taker.extras.order(text);
  }
}
