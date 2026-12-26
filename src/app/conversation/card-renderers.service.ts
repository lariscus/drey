import { refuseTaken } from '../../../shared/taken-id';
import { warnInLog } from '../services/log.service';
import { Injectable } from '@angular/core';
import type { ConversationCardRenderer, Unsubscribe } from '../../../shared/plugin-api/renderer';

/** The base's own namespace: its cards stand in every conversation. */
const CORE = 'core';

/**
 * The card renderers (req-942, ADR-0133, SDK 1.167): a plugin draws its own cards in the base transcript
 * (`api.conversations.registerCardRenderer`). Each plugin registers in its own namespace — `<plugin id>.<name>` — so
 * no plugin can stand in for another's cards; a taken id is refused and logged, the earlier stays. A renderer draws the
 * cards of its own plugin's targets and of the targets it names (`targets`), nobody else's — so no target can have
 * another plugin's renderer draw data it made up (review of req-942). A listener hears
 * every change, so a thread draws the cards of a renderer that registered late, or falls back to their text when it goes.
 */
@Injectable({ providedIn: 'root' })
export class CardRenderersService {
  private readonly renderers = new Map<string, { readonly pluginId: string; readonly renderer: ConversationCardRenderer }>();
  private readonly listeners = new Set<() => void>();

  register(pluginId: string, renderer: ConversationCardRenderer): Unsubscribe {
    if (!renderer.id.startsWith(`${pluginId}.`) || renderer.id.length === pluginId.length + 1) {
      console.warn(`card renderer "${renderer.id}" is outside the namespace of plugin "${pluginId}" — refused`);
      return () => undefined;
    }
    if (this.renderers.has(renderer.id)) {
      return refuseTaken(warnInLog, 'card renderer', renderer.id); // i18n-ignore: a log line's noun
    }
    this.renderers.set(renderer.id, { pluginId, renderer });
    this.changed();
    return () => {
      if (this.renderers.get(renderer.id)?.renderer === renderer) {
        this.renderers.delete(renderer.id);
        this.changed();
      }
    };
  }

  /**
   * The renderer of `id` for a card of target `targetId`, whose registering plugin is `targetOwner` (null: no plugin
   * registered it); null where none is registered or it does not draw that target's cards.
   */
  get(id: string, targetId: string, targetOwner: string | null): ConversationCardRenderer | null {
    const registration = this.renderers.get(id);
    if (registration === undefined) {
      return null;
    }
    const own = registration.pluginId === CORE || (targetOwner !== null && targetOwner === registration.pluginId);
    return own || registration.renderer.targets?.includes(targetId) === true ? registration.renderer : null;
  }

  onChange(listener: () => void): Unsubscribe {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private changed(): void {
    for (const listener of [...this.listeners]) {
      listener();
    }
  }
}
