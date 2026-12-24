/**
 * The API keys: of a model provider one per address (`key-address.ts`), of a search provider one, for their addresses
 * are fixed. The settings hold them as maps (`apiKeys`); nobody picks from one by hand: a reader gets the key from
 * here, as part of the connection it belongs to ({@link connectionOf}, {@link webSearchTarget}), so a key cannot reach
 * another provider or another address.
 */
import { keyName, keyNameParts, requestAddress, UNKNOWN_ADDRESS, withKeyAddresses } from './key-address';
import type { LlmConfig, LlmConnection, ProviderKeys, WebSearchConfig, WebSearchTarget } from './schema';

/** What decides which key a model connection has. */
export interface KeyedConnection {
  readonly provider: string;
  readonly baseUrl: string;
  readonly apiKeys: Readonly<ProviderKeys>;
}

interface KeyedSearch {
  readonly provider: WebSearchConfig['provider'];
  readonly apiKeys: Readonly<ProviderKeys>;
}

/** The key entered for the selected provider at its address; null when there is none. */
export function llmKeyOf({ provider, baseUrl, apiKeys }: KeyedConnection): string | null {
  return apiKeys[keyName(provider, baseUrl)] ?? null;
}

/** Whether this address has no key while another address of the same provider has one. */
export function keyIsElsewhere(llm: KeyedConnection): boolean {
  return llmKeyOf(llm) === null && Object.keys(llm.apiKeys).some((name) => keyNameParts(name).provider === llm.provider);
}

/** Whether a key without a known address can be offered here: the provider has one, and this address has none. */
export function keyIsOffered(llm: KeyedConnection): boolean {
  return llmKeyOf(llm) === null && llmKeyOf({ ...llm, baseUrl: UNKNOWN_ADDRESS }) !== null;
}

/** The keys with the one without a known address moved to the selected address: the owner said it belongs there. */
export function withOfferedKey(llm: KeyedConnection): ProviderKeys {
  const key = llmKeyOf({ ...llm, baseUrl: UNKNOWN_ADDRESS });
  return key === null ? { ...llm.apiKeys } : withLlmKey({ ...llm, apiKeys: withLlmKey({ ...llm, baseUrl: UNKNOWN_ADDRESS }, '') }, key);
}

/** The key of the address a logged request went to. */
export function llmKeyForRequest(apiKeys: Readonly<ProviderKeys>, provider: string, url: string): string | null {
  return llmKeyOf({ provider, baseUrl: requestAddress(provider, url), apiKeys });
}

/** The key stored for the selected search provider; null when it has none. */
export function searchKeyOf({ provider, apiKeys }: KeyedSearch): string | null {
  return apiKeys[provider] ?? null;
}

/** The selected connection with the key of its address, and without all others. */
export function connectionOf(llm: LlmConfig): LlmConnection {
  const { apiKeys: _all, ...connection } = llm;
  return { ...connection, apiKey: llmKeyOf(llm) };
}

/** The web search as a call needs it: the selected provider with its own key only. */
export function webSearchTarget(search: KeyedSearch & Pick<WebSearchConfig, 'enabled' | 'baseUrl'>): WebSearchTarget {
  return { enabled: search.enabled, provider: search.provider, baseUrl: search.baseUrl, apiKey: searchKeyOf(search) ?? '' };
}

/** The keys with the one of the selected provider and address replaced; an empty `key` removes it, the others stay. */
export function withLlmKey({ provider, baseUrl, apiKeys }: KeyedConnection, key: string): ProviderKeys {
  return withKey(apiKeys, keyName(provider, baseUrl), key);
}

/** The keys with the selected search provider's one replaced; an empty `key` removes it, the others stay. */
export function withSearchKey({ provider, apiKeys }: KeyedSearch, key: string): ProviderKeys {
  return withKey(apiKeys, provider, key);
}

function withKey(apiKeys: Readonly<ProviderKeys>, name: string, key: string): ProviderKeys {
  const { [name]: _old, ...others } = apiKeys;
  return key === '' ? others : { ...others, [name]: key };
}

/** The stored map: trimmed, without empty values. A provider this Drey does not know keeps its key. */
export function normalizeProviderKeys(raw: unknown): ProviderKeys {
  const out: ProviderKeys = {};
  for (const [provider, key] of Object.entries(isFields(raw) ? raw : {})) {
    if (typeof key === 'string' && key.trim() !== '') {
      out[provider] = key.trim();
    }
  }
  return out;
}

type Fields = Readonly<Record<string, unknown>>;

const isFields = (value: unknown): value is Fields => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * The settings file with the keys of an older Drey in their place, as they stand there (they may be sealed): a single
 * key goes to the provider the file names, and the key of a model provider to its address (`withKeyAddresses`). Read
 * twice it gives the same. A single key beside a map was written by an older Drey after this one, so it is the newer
 * one for its provider.
 */
export function withKeysInPlace(file: Record<string, unknown>): Record<string, unknown> {
  const out = { ...file };
  if (isFields(file['llm'])) {
    out['llm'] = keysAddressed(keyMoved(file['llm'], UNNAMED_PROVIDER));
  }
  const tools = file['tools'];
  if (isFields(tools) && isFields(tools['webSearch'])) {
    out['tools'] = { ...tools, webSearch: keyMoved(tools['webSearch'], 'duckduckgo' satisfies WebSearchConfig['provider']) };
  }
  return out;
}

/** The provider an `llm` block without one runs on. */
const UNNAMED_PROVIDER = 'lmstudio' satisfies LlmConfig['provider'];

function keysAddressed(llm: Fields): Fields {
  if (!isFields(llm['apiKeys'])) {
    return llm;
  }
  const text = (value: unknown, otherwise: string): string => (typeof value === 'string' ? value : otherwise);
  return { ...llm, apiKeys: withKeyAddresses(normalizeProviderKeys(llm['apiKeys']), text(llm['provider'], UNNAMED_PROVIDER), text(llm['baseUrl'], '')) };
}

/** `unnamed`: the provider a block without one runs on. */
function keyMoved(block: Fields, unnamed: string): Fields {
  if (!('apiKey' in block)) {
    return block;
  }
  const { apiKey, ...rest } = block;
  if (typeof apiKey !== 'string' || apiKey.trim() === '') {
    return rest;
  }
  const provider = typeof block['provider'] === 'string' ? block['provider'] : unnamed;
  return { ...rest, apiKeys: { ...(isFields(block['apiKeys']) ? block['apiKeys'] : {}), [provider]: apiKey } };
}
