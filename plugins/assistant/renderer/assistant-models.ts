import { EFFORT_LEVELS, isEffortLevel, type EffortLevel, type LlmCapabilities } from '../../../shared/llm';
import type { ChosenModel, ConversationModels, ConversationRef, ConversationResponder, DreyPluginApi, LlmModelListing, ModelChoice, ModelOption, PluginModelRow, ProfileSettings } from '../../../shared/plugin-api/renderer';
import { ASSISTANT_RESPONDER_ID } from '../shared/ask.js';
import { readChatNoteFrontmatter, type ChatNoteFrontmatter } from '../shared/chat-note.js';
import { pluginModelOf } from '../../../shared/config/plugin-model.js';
import { PROFILE_IPC, type ProfileAnswer } from '../shared/profiles.js';
import type { EffortPicks } from './effort-picks.js';
import type { ProfileChoice, ProfilePicks } from './profile-picks.js';

type AppSettings = Awaited<ReturnType<DreyPluginApi['appConfig']['get']>>;

type Kept = Pick<ChatNoteFrontmatter, 'effort' | 'profile' | 'pickedModel'>;

export interface AssistantPicks {
  readonly effort: EffortPicks;
  readonly profiles: ProfilePicks;
}

/** Who answers a chat: the profile, and the model chosen for the chat (null: the profile's). */
interface Answering {
  readonly settings: AppSettings;
  readonly id: string;
  /** Null: it was deleted, and nothing answers in its place until he picks another. */
  readonly profile: ProfileSettings | null;
  readonly model: ChosenModel | null;
}

/** The row of a chosen model that cannot answer: the list may hold another one of that name. */
const CHOSEN_ELSEWHERE = 'chosen-elsewhere:';

/**
 * The Assistant as a responder of the renderer (SDK 1.161): its name and its menu of profiles, models and efforts. What is
 * picked is the chat's: it waits for the next message and stands in the chat's note after it. The model list is read
 * when the menu opens (`fresh`), so a provider switched in Settings shows at once. What is kept of the settings is
 * dropped on every config write (`llm.onCapabilitiesChanged`).
 */
export class AssistantModels {
  private settings: Promise<AppSettings> | null = null;
  private listing: LlmModelListing | null = null;

  constructor(
    private readonly api: Pick<DreyPluginApi, 'appConfig' | 'backend' | 'llm' | 'i18n' | 'vault'>,
    private readonly picks: AssistantPicks,
    /** What a message sent now would get without a pick, with a profile of that level. */
    private readonly effortNow: (ofProfile: EffortLevel) => EffortLevel,
  ) {}

  /** Drops the kept settings on every config write; returns the unsubscribe. */
  watch(): () => void {
    return this.api.llm.onCapabilitiesChanged(() => {
      this.settings = null;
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
      models: (conversation, options) => this.models(conversation, options?.fresh === true),
      choose: (conversation, choice) => this.choose(conversation, choice),
    };
  }

  async models(conversation: ConversationRef, fresh = false): Promise<ConversationModels> {
    const kept = await this.kept(conversation.id);
    const answering = await this.show(conversation, kept).catch(() => null);
    if (fresh) {
      this.listing = await this.list();
    }
    if (answering === null) {
      // Settings that cannot be read name no model; the menu still works.
      return modelsOf(this.api.i18n, { model: null }, this.listing);
    }
    const { settings, id, profile, model } = answering;
    const all = settings.profiles?.all ?? [];
    const choice = all.map((one) => ({ id: one.id, label: one.name }));
    if (profile === null) {
      const { i18n } = this.api;
      return { options: [], selected: null, profiles: { options: [{ id, label: i18n.t('assistant.profile.gone'), unavailable: i18n.t('assistant.profile.gone_why') }, ...choice], selected: id, default: settings.profiles!.default } };
    }
    const answer = await this.api.backend.invoke(PROFILE_IPC, { profile: profile.id, ...(model === null ? {} : { model }) }).then((said) => said as ProfileAnswer, () => null);
    const refused = answer !== null && 'refused' in answer ? answer.refused : undefined;
    const taken = answer !== null && 'capabilities' in answer ? answer : null;
    const effort = this.effort(conversation, { kept, profile, caps: taken?.capabilities ?? null });
    const own = profile.model === null ? { model: settings.llm.model, name: settings.llm.modelName } : { model: profile.model, name: profile.modelName };
    const elsewhere = refused !== undefined && model?.provider !== undefined;
    const menu = modelsOf(this.api.i18n, { model: elsewhere ? null : (model?.id ?? null), name: taken?.modelName, own: own.name ?? own.model ?? '' }, this.listing);
    return {
      ...(elsewhere ? withElsewhere(menu, model.id, refused) : menu),
      ...(all.length < 2 ? {} : { profiles: { options: choice, selected: profile.id, default: settings.profiles!.default } }),
      ...(refused === undefined || elsewhere ? {} : { note: refused }),
      ...(effort === undefined ? {} : { effort }),
    };
  }

  async choose(conversation: ConversationRef, choice: ModelChoice): Promise<void> {
    if ('effort' in choice) {
      if (choice.effort !== null && !isEffortLevel(choice.effort)) {
        throw new Error(this.api.i18n.t('assistant.composer.effort_refused'));
      }
      this.picks.effort.pick(conversation, choice.effort);
      return;
    }
    if ('model' in choice) {
      await this.pick(conversation, { model: await this.chosen((choice.model ?? '').trim()) });
      return;
    }
    // Another profile brings its own model and effort.
    this.picks.effort.pick(conversation, null);
    await this.pick(conversation, { profile: choice.profile, model: null });
  }

  private async chosen(id: string): Promise<ChosenModel | null> {
    if (id === '') {
      return null;
    }
    const { connection } = (await this.known()).llm;
    return { id, ...(pluginModelOf(id) !== null || connection === undefined ? {} : connection) };
  }

  /** From here on it counts for the next message, also before the button was drawn again. */
  private async pick(conversation: ConversationRef, choice: Partial<ProfileChoice>): Promise<void> {
    const { profiles } = this.picks;
    profiles.pick(conversation, choice);
    const shown = profiles.shown(conversation);
    if (shown !== undefined) {
      profiles.show(conversation, { ...shown, ...choice });
    }
    await this.show(conversation, await this.kept(conversation.id)).catch(() => undefined);
  }

  /** Who answers next, told to whoever sends the message: at once, before the menu has read anything that takes time. */
  private async show(conversation: ConversationRef, kept: Kept): Promise<Answering> {
    const answering = await this.answering(conversation, kept);
    const { settings, id, profile, model } = answering;
    this.picks.profiles.show(conversation, { profile: id, model, web: profile?.web === true, ...(profile === null || id === settings.profiles!.default ? {} : { name: profile.name }) });
    return answering;
  }

  private known(): Promise<AppSettings> {
    return (this.settings ??= this.api.appConfig.get());
  }

  private async answering(conversation: ConversationRef, kept: Kept): Promise<Answering> {
    const settings = await this.known();
    const waiting = this.picks.profiles.waiting(conversation);
    const { default: first, all } = settings.profiles!;
    const id = waiting.profile ?? kept.profile ?? first;
    return { settings, id, profile: all.find((one) => one.id === id) ?? null, model: waiting.model === undefined ? (kept.pickedModel ?? null) : waiting.model };
  }

  /** The effort section; undefined while the model takes no level. */
  private effort(conversation: ConversationRef, { kept, profile, caps }: { readonly kept: Kept; readonly profile: ProfileSettings; readonly caps: LlmCapabilities | null }): ConversationModels['effort'] {
    const label = (level: EffortLevel): string => this.api.i18n.t(`assistant.effort.${level}`);
    if (caps?.effort === undefined) {
      return caps?.noEffort === undefined ? undefined : { options: EFFORT_LEVELS.map((level) => ({ id: level, label: label(level) })), selected: null, unavailable: caps.noEffort };
    }
    const taken = (level: EffortLevel): boolean => caps.efforts?.includes(level) !== false;
    const waiting = this.picks.effort.waiting(conversation);
    const picked = waiting === undefined ? (isEffortLevel(kept.effort) ? kept.effort : null) : waiting;
    const now = this.effortNow(profile.effort);
    return {
      options: EFFORT_LEVELS.map((level) => ({ id: level, label: label(level), ...(taken(level) ? {} : { unavailable: this.api.i18n.t('assistant.effort.not_taken') }) })),
      // A level the model does not take is not sent, so it does not stand on the button either.
      selected: picked !== null && taken(picked) ? picked : null,
      ...((caps.effort === 'default' || profile.effort !== 'medium') && taken(now) ? { default: label(now) } : {}),
    };
  }

  /** What the chat's note holds. */
  private kept(chat: string | null): Promise<Kept> {
    return chat === null ? Promise.resolve({}) : this.api.vault.readFile(chat).then((file) => readChatNoteFrontmatter(file.content), () => ({}));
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

/** The menu with the chosen model greyed above the others, and why it cannot answer. */
const withElsewhere = (menu: ConversationModels, id: string, why: string): ConversationModels => ({ ...menu, options: [{ id: `${CHOSEN_ELSEWHERE}${id}`, label: id, detail: '', unavailable: why }, ...menu.options], selected: `${CHOSEN_ELSEWHERE}${id}` });

/** The menu for the picked model over a listing (none read yet = no rows, the pick alone): the provider's models, then those of plugins. `own`: the model of the profile. */
export function modelsOf(i18n: Pick<DreyPluginApi['i18n'], 't'>, { model, name, own: ofProfile = '' }: { readonly model: string | null; readonly name?: string | undefined; readonly own?: string }, listing: LlmModelListing | null): ConversationModels {
  const plugins = (listing?.pluginModels ?? []).map((row) => optionOf(i18n, row));
  const listed = listing?.models ?? [];
  const missing = model !== null && model !== '' && !listed.includes(model) && !plugins.some(({ id }) => id === model);
  const own = missing ? [...listed, model] : listed;
  return {
    ...(ofProfile === '' ? {} : { default: { label: ofProfile } }),
    options: [...own.map((id) => ({ id, label: id === model ? (name ?? id) : id, ...(id === model && name !== undefined ? { detail: '' } : {}) })), ...plugins],
    selected: model === '' ? null : model,
    typed: true,
    ...(listing === null || listing.providerLabel === '' ? {} : { source: listing.providerLabel }),
    ...(listing?.error == null ? {} : { note: listing.error }),
  };
}

function optionOf(i18n: Pick<DreyPluginApi['i18n'], 't'>, { id, name, account, unavailable, cannot }: PluginModelRow): ModelOption {
  const lacks = (['tools', 'pictures', 'pdfs'] as const).flatMap((what) => (cannot[what] === undefined ? [] : [i18n.t(`assistant.model.cannot.${what}`, { reason: cannot[what] })]));
  return { id, label: name, detail: account ?? '', ...(lacks.length === 0 ? {} : { lacks }), ...(unavailable === undefined ? {} : { unavailable }) };
}
