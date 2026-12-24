import { refuseTaken } from '../../../shared/taken-id';
import { warnInLog } from '../services/log.service';
import { Injectable } from '@angular/core';
import type { ComposerChip, ComposerChipState, ComposerContext, MentionItem, MentionSource, Unsubscribe } from '../../../shared/plugin-api/renderer';
import { parseTurnAttachment } from '../../../shared/conversation';

interface Registered<T> {
  readonly pluginId: string;
  readonly entry: T;
}

/** The rows the `@` completion lists at most, over every source. */
export const MENTION_LIMIT = 50;

/**
 * The plugins' chips and `@` sources of the composer (SDK 1.169, req-944, ADR-0133). What the reviews of
 * req-942 and req-943 taught holds from the start: an id is `<plugin id>.<name>`, refused and logged otherwise (a taken
 * one too, the earlier stays); every registration hands back its disposer and leaves with its plugin; what a source
 * hands in is read, never cast. Who consents is the side that owns the conversation (review of req-944): a chip or a
 * source stands in its own plugin's conversations — the responder on screen is the plugin's (`<plugin id>` or under
 * `<plugin id>.`); no plugin opts itself into another's. Which apply is a prefix test on the responder id, no walk over
 * the providers of targets. The base's conversation panel alone reads them (`PanelConversations`).
 */
@Injectable({ providedIn: 'root' })
export class ComposerChipsService {
  private readonly chips = new Map<string, Registered<ComposerChip>>();
  private readonly sources = new Map<string, Registered<MentionSource>>();
  private readonly listeners = new Set<() => void>();
  private readonly chipWatches = new Map<string, () => void>();

  registerChip(pluginId: string, chip: ComposerChip): Unsubscribe {
    const off = this.add(this.chips, pluginId, chip, 'composer chip'); // i18n-ignore: a log line's noun
    if (this.chips.get(chip.id)?.entry !== chip) {
      return off;
    }
    const stopWatch = this.watch(chip);
    this.changed();
    return () => {
      stopWatch();
      if (this.chips.get(chip.id)?.entry === chip) {
        off();
        this.changed();
      }
    };
  }

  /**
   * The chips that stand in this conversation, with their state, in registration order;
   * one that throws or is not offered is left out.
   */
  chipsFor(context: ComposerContext): readonly { readonly chip: ComposerChip; readonly state: ComposerChipState }[] {
    const out: { readonly chip: ComposerChip; readonly state: ComposerChipState }[] = [];
    for (const { pluginId, entry } of this.chips.values()) {
      if (!owns(pluginId, context)) {
        continue;
      }
      const state = readState(entry, context);
      if (state !== null) {
        out.push({ chip: { ...entry, toggle: (ctx) => (this.chips.get(entry.id)?.entry === entry ? entry.toggle(ctx) : undefined) }, state });
      }
    }
    return out;
  }

  /** Called after a chip is registered, goes, or says its state changed. */
  onChange(listener: () => void): Unsubscribe {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  registerMentionSource(pluginId: string, source: MentionSource): Unsubscribe {
    return this.add(this.sources, pluginId, source, 'mention source'); // i18n-ignore: a log line's noun
  }

  /**
   * The `@` rows for `query` from the sources that stand here, in registration order, at most {@link MENTION_LIMIT}; a source that fails lists none.
   */
  async mentions(query: string, context: ComposerContext): Promise<readonly MentionItem[]> {
    const own = [...this.sources.values()].filter(({ pluginId }) => owns(pluginId, context));
    const lists = await Promise.all(own.map(({ entry }) => itemsOf(entry, query, context)));
    return lists.flat().slice(0, MENTION_LIMIT);
  }

  private add<T extends { readonly id: string }>(entries: Map<string, Registered<T>>, pluginId: string, entry: T, kind: string): Unsubscribe {
    if (!entry.id.startsWith(`${pluginId}.`) || entry.id.length === pluginId.length + 1) {
      console.warn(`${kind} "${entry.id}" is outside the namespace of plugin "${pluginId}" — refused`);
      return () => undefined;
    }
    if (entries.has(entry.id)) {
      return refuseTaken(warnInLog, kind, entry.id);
    }
    entries.set(entry.id, { pluginId, entry });
    return () => {
      if (entries.get(entry.id)?.entry === entry) {
        entries.delete(entry.id);
      }
    };
  }

  private watch(chip: ComposerChip): () => void {
    try {
      return chip.onChange?.(() => this.changed()) ?? (() => undefined);
    } catch (error) {
      console.warn(`composer chip "${chip.id}" cannot be watched`, error);
      return () => undefined;
    }
  }

  private changed(): void {
    for (const listener of [...this.listeners]) {
      listener();
    }
  }
}

/** Whether the responder of a conversation is the plugin's own. */
function owns(pluginId: string, context: ComposerContext): boolean {
  const id = context.responderId;
  return id === pluginId || id.startsWith(`${pluginId}.`);
}

function readState(chip: ComposerChip, context: ComposerContext): ComposerChipState | null {
  try {
    const state = chip.state(context);
    return state !== null && typeof state === 'object' && typeof state.on === 'boolean' && typeof state.title === 'string' ? state : null;
  } catch (error) {
    console.warn(`composer chip "${chip.id}" failed`, error);
    return null;
  }
}

/** One source's rows, read: a row without a label or with a malformed attachment is left out. */
async function itemsOf(source: MentionSource, query: string, context: ComposerContext): Promise<readonly MentionItem[]> {
  try {
    const items: unknown = await Promise.resolve().then(() => source.items(query, context));
    if (!Array.isArray(items)) {
      return [];
    }
    return items.flatMap((item: unknown): MentionItem[] => {
      const row = item as Partial<MentionItem> | null;
      const attachment = parseTurnAttachment(row?.attachment);
      if (row === null || typeof row.label !== 'string' || attachment === null) {
        return [];
      }
      return [{ label: row.label, ...(typeof row.detail === 'string' ? { detail: row.detail } : {}), attachment }];
    });
  } catch (error) {
    console.warn(`mention source "${source.id}" failed: ${error instanceof Error ? error.message : String(error)}`);
    return [];
  }
}
