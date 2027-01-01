// i18n: catalog
import { AsyncLocalStorage } from 'node:async_hooks';
import { i18n } from '../../shared/i18n';
import { DREY_ABILITY, PROVIDER_PRESETS, atProvider, isPluginPick, leastRights, mayUse, profileInForce, settingsAs, type AppConfig, type PiaProfile, type ProfileModel } from '../../shared/app-config';
import { pluginModelOf, type PluginModelPick } from '../../shared/config/plugin-model';
import type { ChosenModel, TurnProfileRequest } from '../../shared/plugin-api';

export interface TurnProfilePorts {
  /** The settings as they are stored. */
  settings(): AppConfig;
  /** What is kept of a plugin's model; null: it is not there. */
  pluginModel(at: Pick<PluginModelPick, 'source' | 'model'>): PluginModelPick | null;
}

interface Begun {
  readonly id: string;
  /** As it was when the turn began: should it be deleted meanwhile, the answer goes on with it, without its rights. */
  readonly profile: PiaProfile;
  /** The one that answers; null: the one of *AI model*. */
  readonly model: ProfileModel;
}

/** What a tool may rest on. Notes `unasked`: it changes them without a question. */
export type ProfileRight = 'web' | { readonly notes: 'any' | 'unasked' } | { readonly use: string };

/**
 * The profile a running turn has (ADR-0204): the one the message was sent with, whatever is chosen for the chat
 * meanwhile. {@link get} is the one place that says what a turn may do and which model answers it: the model's way, the
 * read point and every tool ask the settings here. Outside a turn it is the settings as they are stored.
 */
export class TurnProfiles {
  private readonly turn = new AsyncLocalStorage<Begun>();

  constructor(private readonly ports: TurnProfilePorts) {}

  /** Runs `work` with a profile. Rejects where the profile or its model is not there. */
  async within<T>(as: TurnProfileRequest, work: () => Promise<T>): Promise<T> {
    const config = this.ports.settings();
    const begun = this.begin(as, config);
    this.checkModel(begun.model, begun.profile.name, config);
    return this.turn.run(begun, work);
  }

  /** The settings with that profile over them. */
  as(request: TurnProfileRequest): AppConfig {
    const config = this.ports.settings();
    const { id, model } = this.begin(request, config);
    return settingsAs(config, id, model);
  }

  private begin({ profile, model }: TurnProfileRequest, config: AppConfig): Begun {
    const id = profile ?? config.profiles.default;
    const own = Object.hasOwn(config.profiles.all, id) ? config.profiles.all[id]! : null;
    if (own === null) {
      throw new Error(i18n.t('conversation.profile.gone'));
    }
    const picked = model === undefined ? own.model : this.modelNamed(model);
    // What its plugin says of it now, such as the room it has.
    return { id, profile: structuredClone(own), model: picked !== null && isPluginPick(picked) ? (this.ports.pluginModel(picked) ?? picked) : picked };
  }

  get(): AppConfig {
    const config = this.ports.settings();
    const begun = this.turn.getStore();
    if (begun === undefined) {
      return config;
    }
    const { id, profile, model } = begun;
    const kept = Object.hasOwn(config.profiles.all, id) ? config : { ...config, profiles: { ...config.profiles, all: { ...config.profiles.all, [id]: { ...profile, rights: leastRights() } } } };
    return settingsAs(kept, id, model);
  }

  /** Whether the profile may use what `key` names (`pluginUse`, `folderUse`); outside a turn nothing is held back. */
  mayUse(key: string): boolean {
    return this.turn.getStore() === undefined || key === DREY_ABILITY || mayUse(profileInForce(this.get()).rights, key);
  }

  /** Why a tool resting on this right no longer runs, once he took it away while the answer is written. */
  lost(right: ProfileRight, tool: string): string | null {
    if (this.turn.getStore() === undefined) {
      return null;
    }
    const { name, rights } = profileInForce(this.get());
    const has = typeof right === 'string' ? rights.web : 'use' in right ? this.mayUse(right.use) : right.notes === 'unasked' ? rights.notes === 'auto' : rights.notes !== 'off';
    return has ? null : `Error: the user took this right away from the profile "${name}" while you answered, so ${tool} does not run any more. Go on without it, and say what is left to do.`;
  }

  private modelNamed({ id, provider, baseUrl }: ChosenModel): ProfileModel {
    const named = pluginModelOf(id);
    if (named === null) {
      return { provider: provider ?? '', baseUrl: baseUrl ?? '', model: id };
    }
    return this.ports.pluginModel(named) ?? { ...named, name: named.model };
  }

  /** A plugin's model is looked up when it is asked, with the plugin's own reason. */
  private checkModel(model: ProfileModel, name: string, { llm }: AppConfig): void {
    if (model !== null && !isPluginPick(model) && !atProvider(model, llm)) {
      const provider = PROVIDER_PRESETS[model.provider as keyof typeof PROVIDER_PRESETS]?.label ?? model.provider;
      throw new Error(i18n.t('conversation.profile.model_gone', { name, model: model.model, provider }));
    }
  }
}
