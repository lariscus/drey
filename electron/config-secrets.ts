/**
 * Keeps the secrets of `app-config.json` encrypted on disk (ADR-0010,
 * later change). Only the secret fields are touched -- the API keys of the
 * model providers, one per address, and of each web search provider, the keys of Drey's own MCP server and, per external
 * MCP server, the values of its environment variables and HTTP headers. Everything else in the file
 * stays plain, readable and hand-editable.
 *
 * A sealed value is the string `enc:v1:<base64>`; the bytes come from the
 * OS (Electron `safeStorage`: DPAPI on Windows, the keychain on macOS, the
 * secret service on Linux) and can only be opened by the same OS user on
 * the same machine. A plain value in one of these fields is still read --
 * that is how a key typed into the file by hand, or one written by an
 * older version, gets in -- and is sealed with the next write.
 *
 * In memory, and over IPC to the Settings screen, the config always holds
 * the plain values. Kept free of Electron imports so it is testable in
 * plain Node; the store passes the cipher in.
 */
import { keyAddress, keyNameParts, UNKNOWN_ADDRESS } from '../shared/config/key-address';
import { PROVIDER_PRESETS, WEB_SEARCH_PROVIDERS, type AppConfig, type LlmProviderId, type ProviderKeys } from '../shared/app-config';

/** The part of `safeStorage` this module needs. */
export interface SecretCipher {
  /** False when the OS offers no real protection; values then stay plain, but for the keys Drey itself makes. */
  isAvailable(): boolean;
  encrypt(plain: string): Uint8Array;
  decrypt(sealed: Uint8Array): string;
}

const SEALED_PREFIX = 'enc:v1:';

export function isSealed(value: string): boolean {
  return value.startsWith(SEALED_PREFIX);
}

/** The key's provider, and its address where that is not the provider's usual one. */
function llmKeyLabel(name: string): string {
  const { provider, address } = keyNameParts(name);
  const preset = PROVIDER_PRESETS[provider as LlmProviderId];
  const usual = address === null || address === UNKNOWN_ADDRESS || address === keyAddress(preset?.defaultBaseUrl ?? '');
  return `Model API key (${preset?.label ?? provider}${usual ? '' : `, ${address}`})`;
}

/**
 * Applies `fn` to every secret of the config and returns the changed copy.
 * `label` names the secret the way the user would recognise it. This one
 * walk is the definition of what counts as a secret.
 */
function mapSecrets(
  config: AppConfig,
  fn: (value: string, label: string) => string | null,
): AppConfig {
  const mapValues = (
    values: Record<string, string>,
    label: (key: string) => string,
  ): Record<string, string> => {
    const out: Record<string, string> = {};
    for (const [key, value] of Object.entries(values)) {
      out[key] = value === '' ? value : (fn(value, label(key)) ?? '');
    }
    return out;
  };
  const mapKeys = (keys: ProviderKeys, label: (provider: string) => string): ProviderKeys =>
    Object.fromEntries(
      Object.entries(keys).flatMap(([provider, key]) => {
        const value = fn(key, label(provider));
        return value === null ? [] : [[provider, value]];
      }),
    );
  return {
    ...config,
    llm: {
      ...config.llm,
      apiKeys: mapKeys(config.llm.apiKeys, llmKeyLabel),
    },
    mcp: { ...config.mcp, keys: config.mcp.keys.map((entry) => ({ ...entry, key: entry.key === '' ? '' : (fn(entry.key, `Key of Drey's MCP server (${entry.name})`) ?? '') })) },
    tools: {
      ...config.tools,
      webSearch: {
        ...config.tools.webSearch,
        apiKeys: mapKeys(
          config.tools.webSearch.apiKeys,
          (id) => `Web search API key (${WEB_SEARCH_PROVIDERS.find((entry) => entry.id === id)?.label ?? id})`,
        ),
      },
      servers: config.tools.servers.map((server) => ({
        ...server,
        transport:
          server.transport.kind === 'http'
            ? {
                ...server.transport,
                headers: mapValues(
                  server.transport.headers,
                  (key) => `MCP server "${server.name}": header ${key}`,
                ),
              }
            : {
                ...server.transport,
                env: mapValues(
                  server.transport.env,
                  (key) => `MCP server "${server.name}": environment variable ${key}`,
                ),
              },
      })),
    },
  };
}

/** Sealed provider keys that could not be opened, as they stand in the file: they are written back until replaced. */
export interface UnopenedKeys {
  readonly llm: ProviderKeys;
  readonly webSearch: ProviderKeys;
}

export const NO_UNOPENED_KEYS: UnopenedKeys = { llm: {}, webSearch: {} };

const without = (keys: ProviderKeys, present: ProviderKeys): ProviderKeys =>
  Object.fromEntries(Object.entries(keys).filter(([provider]) => !Object.hasOwn(present, provider)));

/** What of `unopened` is still waiting: a key entered since for the same provider and address replaces the old one for good. */
export function stillUnopened(unopened: UnopenedKeys, config: AppConfig): UnopenedKeys {
  return {
    llm: without(unopened.llm, config.llm.apiKeys),
    webSearch: without(unopened.webSearch, config.tools.webSearch.apiKeys),
  };
}

/**
 * The config as it goes to disk: every secret sealed, if the OS can, and the unopened keys beside them. The keys
 * of Drey's MCP server are left out when they cannot be sealed: Drey makes them, so nobody has to type them again.
 */
export function sealConfigSecrets(config: AppConfig, cipher: SecretCipher, unopened: UnopenedKeys = NO_UNOPENED_KEYS): AppConfig {
  const sealed = cipher.isAvailable()
    ? mapSecrets(config, (value) =>
        isSealed(value)
          ? value
          : SEALED_PREFIX + Buffer.from(cipher.encrypt(value)).toString('base64'),
      )
    : { ...config, mcp: { ...config.mcp, keys: config.mcp.keys.map((entry) => (isSealed(entry.key) ? entry : { ...entry, key: '' })) } };
  const { llm, tools } = sealed;
  return {
    ...sealed,
    llm: { ...llm, apiKeys: { ...unopened.llm, ...llm.apiKeys } },
    tools: { ...tools, webSearch: { ...tools.webSearch, apiKeys: { ...unopened.webSearch, ...tools.webSearch.apiKeys } } },
  };
}

export interface OpenedConfig {
  /** The config with plain secrets, as the app uses it. */
  config: AppConfig;
  /** Labels of sealed secrets that could not be opened; they are now empty. */
  lost: string[];
  /** The provider keys among them, still sealed. The other lost values are gone with the next write. */
  unopened: UnopenedKeys;
  /** True when the file held a secret in plain text. */
  hadPlainSecrets: boolean;
}

/**
 * The config as read from disk, with its sealed secrets opened. A sealed
 * value that cannot be opened -- the file came from another machine or
 * user, or the OS store is not reachable -- becomes empty and is named in
 * `lost`; nothing else in the config is affected. A provider's key is also
 * handed back sealed (`unopened`), so that a write does not lose it.
 */
export function openConfigSecrets(config: AppConfig, cipher: SecretCipher): OpenedConfig {
  const lost: string[] = [];
  let hadPlainSecrets = false;
  const available = cipher.isAvailable();
  const opened = mapSecrets(config, (value, label) => {
    if (!isSealed(value)) {
      hadPlainSecrets = true;
      return value;
    }
    if (available) {
      try {
        return cipher.decrypt(Buffer.from(value.slice(SEALED_PREFIX.length), 'base64'));
      } catch {
        // falls through to "lost"
      }
    }
    lost.push(label);
    return null;
  });
  const unopened = stillUnopened({ llm: config.llm.apiKeys, webSearch: config.tools.webSearch.apiKeys }, opened);
  return { config: opened, lost, unopened, hadPlainSecrets };
}
