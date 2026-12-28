/** Cuts what a plugin may read out of the app config: field by field, so a new setting stays inside until it is named. */
import type { AppSettings, MainAppSettings } from '../plugin-api';
import { externalToolSources, hasExternalTools } from './normalize';
import { activeLlm, pluginModelId } from './plugin-model';
import type { AppConfig } from './schema';

/** `others`: something else reaches the internet too, a server of a folder the owner connected or an ability's tool (ADR-0204). */
export function windowSettingsOf({ assistant, llm, templates, tools }: AppConfig, others = false): AppSettings {
  return {
    llm: { enabled: llm.enabled, ...(llm.pluginModel === null ? { model: llm.model } : { model: pluginModelId(llm.pluginModel), modelName: llm.pluginModel.name }) },
    assistant: { name: assistant.name },
    templates: { dir: templates.dir, promptsDir: templates.promptsDir },
    tools: { external: others || hasExternalTools(tools), webSearch: externalToolSources(tools).webSearch },
  };
}

export function mainSettingsOf({ assistant, llm, templates, daily, vault, tools }: AppConfig, otherServers: readonly { readonly enabled: boolean }[] = []): MainAppSettings {
  const { enabled, provider, baseUrl, apiKeys, model, maxOutputTokens, contextWindows, mayReadPrivate, modelName, local } = activeLlm(llm);
  const { webSearch } = tools;
  return {
    llm: { enabled, provider, baseUrl, apiKeys: { ...apiKeys }, model, maxOutputTokens, contextWindows: { ...contextWindows }, mayReadPrivate, ...(modelName === undefined ? {} : { modelName }), ...(local === true ? { local } : {}) },
    assistant: { name: assistant.name },
    templates: { dir: templates.dir, promptsDir: templates.promptsDir },
    daily: { dir: daily.dir },
    vault: { linkFallbackVaults: [...vault.linkFallbackVaults] },
    tools: {
      vault: { write: tools.vault.write },
      tasks: { enabled: tools.tasks.enabled },
      templates: { enabled: tools.templates.enabled, write: tools.templates.write },
      webFetch: { enabled: tools.webFetch.enabled },
      webSearch: { enabled: webSearch.enabled, provider: webSearch.provider, apiKeys: { ...webSearch.apiKeys }, baseUrl: webSearch.baseUrl },
      servers: [...tools.servers, ...otherServers].map(({ enabled: on }) => ({ enabled: on })),
    },
  };
}
