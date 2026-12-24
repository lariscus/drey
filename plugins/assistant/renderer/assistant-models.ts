import type { ConversationModels, ConversationResponder, DreyPluginApi, LlmModelListing, ModelChoice } from '../../../shared/plugin-api/renderer';
import { ASSISTANT_RESPONDER_ID } from '../shared/ask.js';

/**
 * req-880 (SDK 1.161): the Assistant as a responder of the renderer — its name, and its model menu: the ONE configured
 * model (`llm.model` of the app config, what Settings → Assistant writes; the transport reads it per call, so a pick holds
 * from the very next question), over the active provider's list. The list is read when the menu opens (`fresh`),
 * so a provider switched in Settings shows at once; the button's label reads only what is kept. An id may be typed
 * by hand. No effort section: the Assistant's turn sends none. What is kept is dropped on every config write
 * (`llm.onCapabilitiesChanged`), so the next read sees a model changed in Settings.
 */
export class AssistantModels {
  private model: string | null | undefined = undefined;
  private listing: LlmModelListing | null = null;

  constructor(private readonly api: Pick<DreyPluginApi, 'appConfig' | 'llm' | 'i18n'>) {}

  /** Drops the kept model on every config write; returns the unsubscribe. */
  watch(): () => void {
    return this.api.llm.onCapabilitiesChanged(() => {
      this.model = undefined;
    });
  }

  /** The responder to register (`api.conversations.registerResponder`). */
  responder(): ConversationResponder {
    return {
      id: ASSISTANT_RESPONDER_ID,
      label: this.api.i18n.t('assistant.responder.label'),
      models: (_conversation, options) => this.models(options?.fresh === true),
      choose: (_conversation, choice) => this.choose(choice),
    };
  }

  async models(fresh: boolean): Promise<ConversationModels> {
    if (this.model === undefined) {
      // A failed read names no model; the menu still works.
      this.model = await this.api.appConfig.get().then((config) => config.llm.model, () => undefined);
    }
    if (fresh) {
      this.listing = await this.list();
    }
    return modelsOf(this.model ?? null, this.listing);
  }

  async choose(choice: ModelChoice): Promise<void> {
    if (!('model' in choice)) {
      throw new Error(this.api.i18n.t('assistant.composer.effort_refused'));
    }
    const next = (choice.model ?? '').trim() || null;
    await this.api.llm.chooseModel(next);
    this.model = next;
  }

  private async list(): Promise<LlmModelListing> {
    try {
      return await this.api.llm.listModels();
    } catch (error) {
      // listModels resolves its failures into `error`; this is belt and braces.
      return { providerLabel: '', models: [], modelListing: false, error: error instanceof Error ? error.message : String(error) };
    }
  }
}

/** The menu for the configured model over a listing (none read yet = no rows, the pick alone). */
export function modelsOf(model: string | null, listing: LlmModelListing | null): ConversationModels {
  const listed = listing?.models ?? [];
  const ids = model !== null && model !== '' && !listed.includes(model) ? [...listed, model] : listed;
  return {
    options: ids.map((id) => ({ id, label: id })),
    selected: model === '' ? null : model,
    typed: true,
    ...(listing === null || listing.providerLabel === '' ? {} : { source: listing.providerLabel }),
    ...(listing?.error == null ? {} : { note: listing.error }),
  };
}
