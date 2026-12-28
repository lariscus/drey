/** Cuts what a plugin may read out of the app config: field by field, so a new setting stays inside until it is named. */
import type { AppSettings, MainAppSettings } from '../plugin-api';
import { externalToolSources, hasExternalTools } from './normalize';
import type { AppConfig } from './schema';

/** `otherServers`: a tool server that is not in the settings is there too, of a folder the owner connected (ADR-0204). */
export function windowSettingsOf({ assistant, llm, templates, tools }: AppConfig, otherServers = false): AppSettings {
  return {
    llm: { enabled: llm.enabled, model: llm.model },
    assistant: { name: assistant.name },
    templates: { dir: templates.dir, promptsDir: templates.promptsDir },
    tools: { external: otherServers || hasExternalTools(tools), webSearch: externalToolSources(tools).webSearch },
  };
}

export function mainSettingsOf({ assistant, llm, templates, daily, vault, tools }: AppConfig, otherServers: readonly { readonly enabled: boolean }[] = []): MainAppSettings {
  const { enabled, provider, baseUrl, apiKeys, model, maxOutputTokens, contextWindows, mayReadPrivate } = llm;
  const { webSearch } = tools;
  return {
    llm: { enabled, provider, baseUrl, apiKeys: { ...apiKeys }, model, maxOutputTokens, contextWindows: { ...contextWindows }, mayReadPrivate },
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
