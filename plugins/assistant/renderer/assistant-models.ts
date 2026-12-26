import { EFFORT_LEVELS, isEffortLevel, type EffortLevel } from '../../../shared/llm';
import type { ConversationModels, ConversationRef, ConversationResponder, DreyPluginApi, LlmModelListing, ModelChoice } from '../../../shared/plugin-api/renderer';
import { ASSISTANT_RESPONDER_ID } from '../shared/ask.js';
import { readChatNoteFrontmatter } from '../shared/chat-note.js';
import type { EffortPicks } from './effort-picks.js';

/**
 * req-880 (SDK 1.161): the Assistant as a responder of the renderer — its name, and its model menu: the ONE configured
 * model (`llm.model` of the app config, what Settings → Assistant writes; the transport reads it per call, so a pick holds
 * from the very next question), over the active provider's list. The list is read when the menu opens (`fresh`),
 * so a provider switched in Settings shows at once; the button's label reads only what is kept. An id may be typed
 * by hand. The effort is the chat's: a pick waits for its next message (`EffortPicks`) and stands in the chat's note
 * after it; the section shows only while the configured model takes a level. What is kept is dropped on every config write
 * (`llm.onCapabilitiesChanged`), so the next read sees a model changed in Settings.
 */
export class AssistantModels {
  private model: string | null | undefined = undefined;
  private listing: LlmModelListing | null = null;

  constructor(
    private readonly api: Pick<DreyPluginApi, 'appConfig' | 'llm' | 'i18n' | 'vault'>,
    private readonly picks: EffortPicks,
    /** What a message sent now would get without a pick. */
    private readonly effortNow: () => EffortLevel,
  ) {}

  /** Drops the kept model on every config write; returns the unsubscribe. */
  watch(): () => void {
    return this.api.llm.onCapabilitiesChanged(() => {
      this.model = undefined;
    });
  }

  /** The responder to register (`api.conversations.registerResponder`). */
  responder(): ConversationResponder {
    const { i18n } = this.api;
    return {
      id: ASSISTANT_RESPONDER_ID,
      get label() {
        return i18n.t('assistant.speaker.assistant');
      },
      models: async (conversation, options) => {
        const [models, effort] = await Promise.all([this.models(options?.fresh === true), this.effort(conversation)]);
        return effort === undefined ? models : { ...models, effort };
      },
      choose: (conversation, choice) => this.choose(conversation, choice),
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

  async choose(conversation: ConversationRef, choice: ModelChoice): Promise<void> {
    if (!('model' in choice)) {
      if (choice.effort !== null && !isEffortLevel(choice.effort)) {
        throw new Error(this.api.i18n.t('assistant.composer.effort_refused'));
      }
      this.picks.pick(conversation, choice.effort);
      return;
    }
    const next = (choice.model ?? '').trim() || null;
    await this.api.llm.chooseModel(next);
    this.model = next;
  }

  /** The effort section; undefined while the configured model takes no level. */
  private async effort(conversation: ConversationRef): Promise<ConversationModels['effort']> {
    const use = await this.api.llm.capabilities().then((caps) => caps.effort, () => undefined);
    if (use === undefined) {
      return undefined;
    }
    const waiting = this.picks.waiting(conversation);
    const label = (level: EffortLevel): string => this.api.i18n.t(`assistant.effort.${level}`);
    return {
      options: EFFORT_LEVELS.map((level) => ({ id: level, label: label(level) })),
      selected: waiting === undefined ? await this.kept(conversation.id) : waiting,
      ...(use === 'default' ? { default: label(this.effortNow()) } : {}),
    };
  }

  /** The level the chat's note holds. */
  private async kept(chat: string | null): Promise<EffortLevel | null> {
    const effort = chat === null ? undefined : await this.api.vault.readFile(chat).then((file) => readChatNoteFrontmatter(file.content).effort, () => undefined);
    return isEffortLevel(effort) ? effort : null;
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
