/** The providers of a model: their ids, what is known of each before it is asked, and the form of the keys. */
import type { LlmCapabilities } from '../llm';

/** The LM Studio OpenAI-compatible endpoint, default port. */
export const LM_STUDIO_DEFAULT_BASE_URL = 'http://localhost:1234/v1';

/** API keys by name: a search provider's id, or a model provider's id and address (`keyName`). */
export type ProviderKeys = Record<string, string>;

/**
 * Which backend the `LlmClient` router picks per call (ADR-0047). The
 * default stays the local OpenAI-compatible endpoint; every other entry is
 * a documented, opt-in exception to the app's local-first rule.
 */
export type LlmProviderId =
  | 'lmstudio' // local OpenAI-compat, http://localhost:1234/v1, key optional
  | 'openai-compat' // same client, any user-typed URL (Ollama/vLLM/llama.cpp/Unsloth/...)
  | 'openrouter' // openai-compat client, https://openrouter.ai/api/v1, key required
  | 'anthropic' // Anthropic-Messages client, https://api.anthropic.com
  | 'zai-glm' // Anthropic-Messages client, https://api.z.ai/api/anthropic (GLM Coding Plan)
  | 'claude-code' // `claude -p` headless CLI, stream-json + --resume sessions
  | 'copilot-cli'; // `copilot -p` CLI (capabilities per spike)

/** How a provider is reached -- picks the client class AND the Settings field group. */
export type LlmProviderClient =
  | 'openai-compat'
  | 'anthropic-messages'
  | 'claude-code-cli'
  | 'copilot-cli';

/** Which field block the LLM settings page renders for a provider. */
export type LlmProviderFieldGroup = 'http' | 'cli';

/**
 * One entry of `PROVIDER_PRESETS`: the static facts the Settings screen
 * renders from without instantiating anything. `capabilities` is a static
 * copy for the hint text; `capabilities()` on the live provider is the
 * runtime truth (they are kept in sync by construction).
 */
export interface LlmProviderPreset {
  label: string;
  client: LlmProviderClient;
  /** Initial `baseUrl` when switching to this provider; `null` for field-less groups. */
  defaultBaseUrl: string | null;
  requiresApiKey: boolean;
  capabilities: LlmCapabilities;
  fieldGroup: LlmProviderFieldGroup;
  /** No build of this app can run it yet: it is not offered. */
  unbuilt?: boolean;
}

const HTTP_TOOLS: LlmCapabilities = {
  tools: true,
  streaming: true,
  sessions: false,
  modelListing: true,
  imageAttachments: true,
  effort: 'picked',
};

const NO_TOOLS: LlmCapabilities = {
  tools: false,
  streaming: true,
  sessions: false,
  modelListing: false,
  imageAttachments: false,
};

/**
 * The provider catalogue behind the Settings "LLM" provider select. The
 * first entry is the app's default and the only one that needs nothing
 * from the network outside the user's machine.
 */
export const PROVIDER_PRESETS: Record<LlmProviderId, LlmProviderPreset> = {
  lmstudio: {
    label: 'LM Studio (local)',
    client: 'openai-compat',
    defaultBaseUrl: LM_STUDIO_DEFAULT_BASE_URL,
    requiresApiKey: false,
    capabilities: HTTP_TOOLS,
    fieldGroup: 'http',
  },
  'openai-compat': {
    label: 'OpenAI-compatible server',
    client: 'openai-compat',
    defaultBaseUrl: LM_STUDIO_DEFAULT_BASE_URL,
    requiresApiKey: false,
    capabilities: HTTP_TOOLS,
    fieldGroup: 'http',
  },
  openrouter: {
    label: 'OpenRouter',
    client: 'openai-compat',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    requiresApiKey: true,
    capabilities: HTTP_TOOLS,
    fieldGroup: 'http',
  },
  anthropic: {
    label: 'Anthropic API',
    client: 'anthropic-messages',
    defaultBaseUrl: 'https://api.anthropic.com',
    requiresApiKey: true,
    capabilities: { ...HTTP_TOOLS, effort: 'default' },
    fieldGroup: 'http',
  },
  'zai-glm': {
    label: 'Z.ai GLM (Coding Plan)',
    client: 'anthropic-messages',
    defaultBaseUrl: 'https://api.z.ai/api/anthropic',
    requiresApiKey: true,
    capabilities: HTTP_TOOLS,
    fieldGroup: 'http',
  },
  'claude-code': {
    label: 'Claude Code (CLI, no tools)',
    client: 'claude-code-cli',
    defaultBaseUrl: null,
    requiresApiKey: false,
    capabilities: { ...NO_TOOLS, sessions: true, imageAttachments: true, effort: 'default' },
    fieldGroup: 'cli',
  },
  'copilot-cli': {
    label: 'GitHub Copilot CLI',
    unbuilt: true,
    client: 'copilot-cli',
    defaultBaseUrl: null,
    requiresApiKey: false,
    capabilities: NO_TOOLS,
    fieldGroup: 'cli',
  },
};

/**
 * The ids in a form `normalizeLlmProvider` (and a `<select>`) can walk.
 * Derived, kept next to the record so a new preset cannot forget itself.
 */
export const PROVIDER_PRESET_IDS = Object.keys(PROVIDER_PRESETS) as LlmProviderId[];
