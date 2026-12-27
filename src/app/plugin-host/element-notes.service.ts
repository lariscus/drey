import { Injectable } from '@angular/core';
import { elementNoteText } from '../../../shared/element-note-text';
import type { ElementNote, ElementNoteOutcome, ElementNoteReceiver, ElementNotesApi } from '../../../shared/plugin-api/renderer';

/** What a plugin answered, as the type promises it; anything unclear is not taken. */
function outcomeOf(answer: unknown): ElementNoteOutcome {
  const { taken, reason } = (answer ?? {}) as { readonly taken?: unknown; readonly reason?: unknown };
  return taken === true ? { taken } : { taken: false, reason: typeof reason === 'string' ? reason.slice(0, 300) : '' };
}

const isOffered = (receiver: ElementNoteReceiver): boolean => receiver.offered?.() ?? true;

/**
 * Who takes a note about an element of a web page (SDK 1.228, ADR-0158). The browser asks here whether there is anybody
 * at all, and hands a finished note to the receiver the owner chose; the base reads nothing of it.
 */
@Injectable({ providedIn: 'root' })
export class ElementNotesService {
  private readonly receivers = new Map<string, ElementNoteReceiver>();
  private readonly listeners = new Set<() => void>();

  /** The door as one plugin sees it; `track` ends a registration with the plugin. */
  apiFor(pluginId: string, track: (off: () => void) => () => void): ElementNotesApi {
    return {
      registerReceiver: (receiver) => track(this.register(pluginId, receiver)),
      receivers: () => [...this.receivers.values()].filter(isOffered).map(({ id, label }) => ({ id, label })),
      onReceiversChange: (listener) => track(this.listen(listener)),
      send: (receiverId, note) => this.send(receiverId, note),
      asText: (note) => elementNoteText(note),
    };
  }

  private register(pluginId: string, receiver: ElementNoteReceiver): () => void {
    if (!receiver.id.startsWith(`${pluginId}.`) || this.receivers.has(receiver.id)) {
      console.warn(`element notes: the receiver "${receiver.id}" of plugin ${pluginId} is refused: its id is taken or not its own`);
      return () => undefined;
    }
    this.receivers.set(receiver.id, receiver);
    const off = receiver.onChange?.(() => this.changed());
    this.changed();
    return () => {
      off?.();
      if (this.receivers.get(receiver.id) === receiver) {
        this.receivers.delete(receiver.id);
        this.changed();
      }
    };
  }

  private listen(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private async send(receiverId: string, note: ElementNote): Promise<ElementNoteOutcome> {
    try {
      const receiver = this.receivers.get(receiverId);
      return outcomeOf(receiver === undefined || !isOffered(receiver) ? null : await receiver.receive(note));
    } catch (error) {
      return { taken: false, reason: error instanceof Error ? error.message : String(error) };
    }
  }

  private changed(): void {
    for (const listener of [...this.listeners]) {
      try {
        listener();
      } catch (error) {
        console.error('element notes: a listener failed', error);
      }
    }
  }
}
