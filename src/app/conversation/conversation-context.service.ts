import { refuseTaken } from '../../../shared/taken-id';
import { warnInLog } from '../services/log.service';
import { Injectable } from '@angular/core';
import type { ContextBlock, ContextDraft, ContextProvider, Unsubscribe } from '../../../shared/plugin-api/renderer';
import {
  NOTE_CHIP,
  SELECTION_CHIP,
  BASE_DOCUMENT_CONTEXT,
  BASE_SELECTION_CONTEXT,
  documentBlock,
  missingContextBlock,
  selectionBlock,
} from '../../../shared/conversation';

/** What the base's own providers read: the focus document and the editor's selection. */
export interface BaseContextSources {
  /** The base providers' names for the owner (`chat.context.document`, `chat.context.selection`). */
  labels?: { readonly document: string; readonly selection: string };
  focusDocument(): string | null;
  /** Whether the tab of that key holds changes that are not saved yet. */
  edited?(key: string): boolean;
  selection(): { readonly path: string | null; readonly text: string; readonly vaultId?: string; readonly unsaved?: true } | null;
}

export const BASE_DOCUMENT = BASE_DOCUMENT_CONTEXT;
export const BASE_SELECTION = BASE_SELECTION_CONTEXT;

/**
 * The context providers (ADR-0133, req-883): what rides a turn as reference. Plugins register providers
 * (`api.conversations.registerContext`); the base's own are the document and the selection. A composer gathers the
 * providers it switched on, in its order. No provider has a time limit — a lookup may take long — and the draft's `signal` (the send's Stop) ends the wait: `gather` then rejects with an `AbortError`.
 * A provider that throws or rejects is not dropped silently: it is logged and its place holds a
 * `missingContextBlock`, so the turn states what is missing.
 */
@Injectable({ providedIn: 'root' })
export class ConversationContextService {
  private readonly providers = new Map<string, ContextProvider>();
  private sources: BaseContextSources | null = null;

  constructor() {
    const sources = (): BaseContextSources | null => this.sources;
    this.providers.set(BASE_DOCUMENT, {
      id: BASE_DOCUMENT,
      get label() {
        return sources()?.labels?.document ?? BASE_DOCUMENT;
      },
      // SDK 1.169 (req-944): the composer's note chip switches it on.
      chip: NOTE_CHIP,
      gather: (draft) => Promise.resolve(this.documentBlock(draft)),
    });
    this.providers.set(BASE_SELECTION, {
      id: BASE_SELECTION,
      get label() {
        return sources()?.labels?.selection ?? BASE_SELECTION;
      },
      // SDK 1.169: the composer's selection chip switches it on.
      chip: SELECTION_CHIP,
      gather: () => Promise.resolve(this.selectionBlock()),
    });
  }

  /** The plugin host hands the base providers what they read. */
  useSources(sources: BaseContextSources): void {
    this.sources = sources;
  }

  /** True while a provider of this id is registered. */
  has(id: string): boolean {
    return this.providers.has(id);
  }

  /**
   * A plugin's provider (review of req-944): its id is `<plugin id>.<name>`, and it hangs on its own chip
   * (`<plugin id>.<name>`) — never on the note or selection chip, nor on another plugin's (the base's Vault chip was
   * removed, owner 2026-12-20). Refused and logged otherwise.
   */
  registerFor(pluginId: string, provider: ContextProvider): Unsubscribe {
    const own = (id: string): boolean => id.startsWith(`${pluginId}.`) && id.length > pluginId.length + 1;
    if (!own(provider.id) || (provider.chip !== undefined && !own(provider.chip))) {
      console.warn(`context provider "${provider.id}" on chip "${provider.chip ?? ''}" is outside the namespace of plugin "${pluginId}" — refused`);
      return () => undefined;
    }
    return this.register(provider);
  }

  register(provider: ContextProvider): Unsubscribe {
    if (this.providers.has(provider.id)) {
      return refuseTaken(warnInLog, 'context provider', provider.id); // i18n-ignore: a log line's noun
    }
    this.providers.set(provider.id, provider);
    return () => {
      if (this.providers.get(provider.id) === provider) {
        this.providers.delete(provider.id);
      }
    };
  }

  async gather(draft: ContextDraft): Promise<readonly ContextBlock[]> {
    const chips = new Set(draft.chips ?? []);
    // req-939: after the providers named, every one on a chip that is on, in registration order.
    const onChip = [...this.providers.values()].filter((provider) => provider.chip !== undefined && chips.has(provider.chip)).map((provider) => provider.id);
    const named = [...new Set([...draft.on, ...onChip])].flatMap((id) => {
      const provider = this.providers.get(id);
      return provider === undefined ? [] : [provider];
    });
    const all = Promise.all(named.map((provider) => this.one(provider, draft)));
    const gathered = await (draft.signal === undefined ? all : Promise.race([all, aborted(draft.signal)]));
    return gathered.flat();
  }

  /** One provider's blocks; a provider that throws or rejects is logged and stands as a missing block. */
  private async one(provider: ContextProvider, draft: ContextDraft): Promise<readonly ContextBlock[]> {
    try {
      return await provider.gather(draft);
    } catch (error) {
      if (draft.signal?.aborted === true) {
        return [];
      }
      const reason = error instanceof Error ? error.message : String(error);
      console.warn(`context provider "${provider.id}" failed: ${reason}`);
      return [missingContextBlock(provider.id, provider.label)];
    }
  }

  private documentBlock(draft: ContextDraft): readonly ContextBlock[] {
    const path = draft.document ?? this.sources?.focusDocument() ?? null;
    return path === null || path === '' ? [] : [documentBlock(path, this.sources?.edited?.(path) === true)];
  }

  private selectionBlock(): readonly ContextBlock[] {
    const selection = this.sources?.selection() ?? null;
    if (selection === null || selection.text.trim() === '') {
      return [];
    }
    return [selectionBlock(selection.text, selection.path, selection.vaultId, selection.unsaved === true)];
  }
}

/** Rejects with an `AbortError` once the send is stopped. */
function aborted(signal: AbortSignal): Promise<never> {
  return new Promise<never>((_resolve, reject) => {
    // i18n-ignore: an error's message, never on screen
    const stop = (): void => reject(new DOMException('the send was stopped while its context was gathered', 'AbortError'));
    if (signal.aborted) {
      stop();
    } else {
      signal.addEventListener('abort', stop, { once: true });
    }
  });
}
