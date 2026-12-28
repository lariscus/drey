/**
 * A model of a plugin in place of the provider's (ADR-0211). The choice lies over the connection of Settings and leaves
 * it as it is, its key, address and *May read private folders* included. Everything that asks where a request goes, or
 * what it may carry, asks {@link activeLlm}.
 */
import { pluginModelId, providerOfSource, type PluginModelPick } from './plugin-model-name';
import type { LlmConfig } from './schema';

export { isPluginProvider, pluginModelId, pluginModelOf, providerOfSource, type PluginModelPick } from './plugin-model-name';

/** Where a request goes now. `provider` is a preset's id, or `plugin:<source>`. */
export interface ActiveLlm extends Omit<LlmConfig, 'provider' | 'pluginModel' | 'privateSources'> {
  readonly provider: string;
  /** The name of a plugin's model; absent: `model` is all there is. */
  readonly modelName?: string;
  /** A plugin's model on this computer. */
  readonly local?: true;
}

/** The connection a request takes now. A plugin's model never inherits what he allowed the provider. */
export function activeLlm({ pluginModel, privateSources, ...llm }: LlmConfig): ActiveLlm {
  if (pluginModel == null) {
    return llm;
  }
  const { source, model, name, contextTokens, local } = pluginModel;
  return {
    ...llm,
    provider: providerOfSource(source),
    baseUrl: '',
    apiKeys: {},
    model,
    modelName: name,
    contextWindows: contextTokens === undefined ? {} : { [model]: contextTokens },
    mayReadPrivate: privateSources.includes(source),
    ...(local === true ? { local } : {}),
  };
}

/** Another provider, address or model chosen in Settings is a choice too: it takes the place of the plugin's model. */
export function withoutOvertaken(previous: LlmConfig, next: LlmConfig): LlmConfig {
  const chosen = next.provider !== previous.provider || next.baseUrl !== previous.baseUrl || next.model !== previous.model;
  const kept = next.pluginModel !== null && previous.pluginModel !== null && pluginModelId(next.pluginModel) === pluginModelId(previous.pluginModel);
  return chosen && kept ? { ...next, pluginModel: null } : next;
}

export function normalizePluginModel(raw: unknown): PluginModelPick | null {
  const { source, model, name, contextTokens, local } = (raw ?? {}) as Record<string, unknown>;
  if (typeof source !== 'string' || typeof model !== 'string' || source === '' || model === '') {
    return null;
  }
  return {
    source,
    model,
    name: typeof name === 'string' && name !== '' ? name : model,
    ...(typeof contextTokens === 'number' && Number.isInteger(contextTokens) && contextTokens > 0 ? { contextTokens } : {}),
    ...(local === true ? { local } : {}),
  };
}

export const normalizeSources = (raw: unknown): string[] => (Array.isArray(raw) ? [...new Set(raw.filter((one): one is string => typeof one === 'string' && one !== ''))] : []);
